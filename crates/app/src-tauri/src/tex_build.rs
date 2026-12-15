//! LaTeX builds: compiles a root `.tex` file to PDF with the locally installed
//! `latexmk`. Design, flags and error codes are documented in
//! `docs/06-architecture.md` § LaTeX builds; update that section with this file.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use tracing::{info, warn};

use crate::dto::TexBuildResultDto;

// Error codes, sent to the frontend as a `CODE: message` prefix.
// Keep in sync with `crates/app/src/api/errors.ts`.
pub const TEX_ENGINE_NOT_FOUND: &str = "TEX_ENGINE_NOT_FOUND";
pub const TEX_NOT_ROOT: &str = "TEX_NOT_ROOT";
pub const TEX_ROOT_INVALID: &str = "TEX_ROOT_INVALID";
pub const TEX_BUILD_IN_PROGRESS: &str = "TEX_BUILD_IN_PROGRESS";
pub const TEX_BUILD_FAILED: &str = "TEX_BUILD_FAILED";
pub const TEX_PDF_NOT_FOUND: &str = "TEX_PDF_NOT_FOUND";
pub const TEX_BUILD_TIMEOUT: &str = "TEX_BUILD_TIMEOUT";

/// Upper bound for one build. A first LuaLaTeX run that has to build its font
/// cache can take several minutes.
pub const BUILD_TIMEOUT: Duration = Duration::from_secs(600);

const MAGIC_WINDOW_BYTES: usize = 4 * 1024;
const SOURCE_SCAN_BYTES: u64 = 1024 * 1024;
const OUTPUT_TAIL_BYTES: usize = 64 * 1024;
const MAX_ERROR_CHARS: usize = 300;
const POLL_INTERVAL: Duration = Duration::from_millis(50);
/// How long to wait for the output readers after the child has exited. A
/// grandchild that inherited the pipe can keep it open indefinitely.
const READER_GRACE: Duration = Duration::from_secs(2);
const CLEAN_TIMEOUT: Duration = Duration::from_secs(20);
/// Slack for file systems that store modification times in whole seconds.
const MTIME_SLACK: Duration = Duration::from_secs(1);
const AUX_SWEEP_DEPTH: usize = 3;

/// Searched after `PATH`. A macOS GUI app does not inherit the shell `PATH`,
/// so the usual TeX locations have to be named.
const EXTRA_SEARCH_DIRS: &[&str] = &[
    "/Library/TeX/texbin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/texbin",
    "/usr/bin",
];

const LATEXMK_BIN: &str = if cfg!(windows) {
    "latexmk.exe"
} else {
    "latexmk"
};

// ── Engine ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TexEngine {
    PdfLatex,
    XeLatex,
    LuaLatex,
}

impl TexEngine {
    pub fn name(self) -> &'static str {
        match self {
            TexEngine::PdfLatex => "pdflatex",
            TexEngine::XeLatex => "xelatex",
            TexEngine::LuaLatex => "lualatex",
        }
    }

    fn latexmk_flag(self) -> &'static str {
        match self {
            TexEngine::PdfLatex => "-pdf",
            TexEngine::XeLatex => "-xelatex",
            TexEngine::LuaLatex => "-lualatex",
        }
    }

    fn from_name(name: &str) -> Option<Self> {
        match name.trim().to_ascii_lowercase().as_str() {
            "pdflatex" => Some(TexEngine::PdfLatex),
            "xelatex" => Some(TexEngine::XeLatex),
            "lualatex" => Some(TexEngine::LuaLatex),
            _ => None,
        }
    }
}

/// What to build, resolved by `handlers::handle_plan_tex_build`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TexBuildPlan {
    /// Root document, relative to the workspace, with `/` separators.
    pub root_rel: String,
    pub root_abs: PathBuf,
    pub engine: TexEngine,
}

// ── Reading sources ─────────────────────────────────────────────────────

/// Reads the start of a `.tex` file (1 MB at most) for inspection.
pub fn read_source(path: &Path) -> std::io::Result<String> {
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(SOURCE_SCAN_BYTES)
        .read_to_end(&mut bytes)?;
    Ok(decode_source(&bytes))
}

/// Lossy on purpose: a Latin-1 source builds fine and must not fail here.
fn decode_source(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

fn magic_window(content: &str) -> &str {
    let mut end = content.len().min(MAGIC_WINDOW_BYTES);
    while !content.is_char_boundary(end) {
        end -= 1;
    }
    &content[..end]
}

/// The part of a line before its first unescaped `%`.
fn strip_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 2,
            b'%' => return &line[..i],
            _ => i += 1,
        }
    }
    line
}

/// `% !TEX <key> = <value>` comments (TeXShop and TeXworks convention) in the
/// first 4 KB, as lower-cased key and trimmed value.
fn magic_comments(content: &str) -> impl Iterator<Item = (String, &str)> {
    magic_window(content).lines().filter_map(|line| {
        let rest = line.trim().strip_prefix('%')?;
        let rest = rest.trim_start_matches('%').trim_start();
        let tag = rest.get(..4)?;
        if !tag.eq_ignore_ascii_case("!tex") {
            return None;
        }
        let (key, value) = rest[4..].split_once('=')?;
        let value = value.trim();
        if value.is_empty() {
            return None;
        }
        Some((key.trim().to_ascii_lowercase(), value))
    })
}

/// The value of a `% !TEX root = ...` comment.
pub fn magic_root(content: &str) -> Option<String> {
    magic_comments(content)
        .find(|(key, _)| key == "root")
        .map(|(_, value)| value.to_string())
}

fn magic_program(content: &str) -> Option<TexEngine> {
    magic_comments(content)
        .filter(|(key, _)| key == "program" || key == "ts-program")
        .find_map(|(_, value)| TexEngine::from_name(value))
}

pub fn has_documentclass(content: &str) -> bool {
    content
        .lines()
        .any(|line| strip_comment(line).contains("\\documentclass"))
}

/// Chooses the engine from the root file: a `% !TEX program` comment, then
/// packages and primitives in the preamble, then pdfLaTeX.
pub fn detect_engine(content: &str) -> TexEngine {
    if let Some(engine) = magic_program(content) {
        return engine;
    }
    const LUA_ONLY: &[&str] = &["\\directlua", "luaotfload", "luacode", "luatexja"];
    const XE_ONLY: &[&str] = &["xeCJK", "xltxtra", "xunicode"];
    const UNICODE_ENGINE: &[&str] = &["fontspec", "unicode-math", "polyglossia"];

    let (mut lua, mut xe, mut unicode) = (false, false, false);
    for line in content.lines() {
        let code = strip_comment(line);
        if code.contains("\\begin{document}") {
            break;
        }
        lua |= LUA_ONLY.iter().any(|m| code.contains(m));
        xe |= XE_ONLY.iter().any(|m| code.contains(m));
        unicode |= UNICODE_ENGINE.iter().any(|m| code.contains(m));
    }
    if lua {
        TexEngine::LuaLatex
    } else if xe {
        TexEngine::XeLatex
    } else if unicode {
        TexEngine::LuaLatex
    } else {
        TexEngine::PdfLatex
    }
}

// ── Toolchain ───────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct TexToolchain {
    pub latexmk: PathBuf,
    /// `PATH` for the child. latexmk calls the engine, `perl` and `biber` by
    /// name, so its own directory has to be on it.
    pub child_path: OsString,
}

impl TexToolchain {
    /// Looks for latexmk with the process `PATH`.
    pub fn discover() -> Result<Self, String> {
        let extra: Vec<PathBuf> = EXTRA_SEARCH_DIRS.iter().map(PathBuf::from).collect();
        find_latexmk(std::env::var_os("PATH").as_deref(), &extra)
    }
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Searches the entries of `path_env`, then `extra_dirs`, for latexmk.
pub fn find_latexmk(
    path_env: Option<&OsStr>,
    extra_dirs: &[PathBuf],
) -> Result<TexToolchain, String> {
    let mut dirs: Vec<PathBuf> = path_env
        .map(|p| std::env::split_paths(p).collect())
        .unwrap_or_default();
    dirs.retain(|d| !d.as_os_str().is_empty());
    for dir in extra_dirs {
        if !dirs.contains(dir) {
            dirs.push(dir.clone());
        }
    }

    let Some(latexmk) = dirs
        .iter()
        .map(|d| d.join(LATEXMK_BIN))
        .find(|candidate| is_executable_file(candidate))
    else {
        let searched: Vec<String> = dirs.iter().map(|d| d.display().to_string()).collect();
        return Err(format!(
            // The instruction comes first: the list can be long and the
            // frontend clips the message.
            "{TEX_ENGINE_NOT_FOUND}: latexmk was not found. Install MacTeX or TeX Live; on BasicTeX run \"sudo tlmgr install latexmk\". Searched: {}",
            searched.join(", ")
        ));
    };

    let mut child_dirs = Vec::with_capacity(dirs.len() + 1);
    if let Some(own_dir) = latexmk.parent() {
        child_dirs.push(own_dir.to_path_buf());
    }
    for dir in dirs {
        if !child_dirs.contains(&dir) {
            child_dirs.push(dir);
        }
    }
    let child_path = std::env::join_paths(child_dirs)
        .map_err(|e| format!("{TEX_ENGINE_NOT_FOUND}: cannot compose PATH for latexmk: {e}"))?;
    Ok(TexToolchain {
        latexmk,
        child_path,
    })
}

// ── Registry of running builds ──────────────────────────────────────────

#[derive(Debug, Clone)]
struct RunningBuild {
    /// Process group of the latexmk child (equal to its PID).
    pgid: u32,
    started: SystemTime,
    root_abs: PathBuf,
    toolchain: TexToolchain,
}

/// One build per root document at a time. Cloning yields another handle to
/// the same registry.
#[derive(Clone, Default)]
pub struct TexBuildRegistry {
    // `None` while the build is registered but has no live child process.
    inner: Arc<Mutex<HashMap<PathBuf, Option<RunningBuild>>>>,
}

/// Holds a root's slot in the registry and frees it on drop.
pub struct TexBuildGuard {
    registry: TexBuildRegistry,
    key: PathBuf,
}

impl TexBuildRegistry {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<PathBuf, Option<RunningBuild>>> {
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Claims `root_abs`. The key is the canonical path, so two symlink
    /// aliases of one file cannot build concurrently.
    pub fn begin(&self, root_abs: &Path) -> Result<TexBuildGuard, String> {
        let key = std::fs::canonicalize(root_abs).unwrap_or_else(|_| root_abs.to_path_buf());
        let mut map = self.lock();
        if map.contains_key(&key) {
            return Err(format!(
                "{TEX_BUILD_IN_PROGRESS}: a build of {} is already running",
                root_abs.display()
            ));
        }
        map.insert(key.clone(), None);
        Ok(TexBuildGuard {
            registry: self.clone(),
            key,
        })
    }

    /// Number of builds that currently have a live child process.
    pub fn running_count(&self) -> usize {
        self.lock().values().filter(|v| v.is_some()).count()
    }

    /// Kills every running build and removes the auxiliary files it was
    /// writing. Called when the app exits, because a build would otherwise
    /// keep running with nothing left to enforce its timeout.
    pub fn kill_all(&self) {
        let running: Vec<RunningBuild> = self.lock().values().flatten().cloned().collect();
        for build in running {
            warn!(root = %build.root_abs.display(), "killing running LaTeX build");
            kill_process_group(build.pgid);
            clean_after_kill(&build.root_abs, build.started, &build.toolchain);
        }
    }
}

impl TexBuildGuard {
    fn set_running(&self, running: Option<RunningBuild>) {
        if let Some(slot) = self.registry.lock().get_mut(&self.key) {
            *slot = running;
        }
    }
}

impl Drop for TexBuildGuard {
    fn drop(&mut self) {
        self.registry.lock().remove(&self.key);
    }
}

// ── Running latexmk ─────────────────────────────────────────────────────

#[cfg(unix)]
fn kill_process_group(pgid: u32) {
    let result = Command::new("/bin/kill")
        .args(["-KILL", "--", &format!("-{pgid}")])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    if let Err(e) = result {
        warn!(pgid, error = %e, "failed to run kill for LaTeX build");
    }
}

// Unverified platform: only the direct child is killed (see `wait_with_deadline`).
#[cfg(not(unix))]
fn kill_process_group(_pgid: u32) {}

/// latexmk runs the engine through `sh` with the file name between double
/// quotes. It refuses `$ % ~ " \` itself but accepts a backtick, which the
/// shell would then execute. The create dialog refuses the same characters:
/// keep `TEX_UNSUPPORTED_NAME_CHARS` in `crates/app/src/utils/fileExtensions.ts`
/// in sync.
const UNSUPPORTED_NAME_CHARS: &[char] = &['`', '$', '%', '~', '"', '\\'];

/// Refuses a root whose file name latexmk cannot be given safely.
pub fn check_root_name(root_abs: &Path) -> Result<(), String> {
    let name = root_abs
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match name
        .chars()
        .find(|c| UNSUPPORTED_NAME_CHARS.contains(c) || c.is_control())
    {
        Some(bad) => Err(format!(
            "{TEX_ROOT_INVALID}: the file name \"{}\" contains {:?}, which latexmk cannot handle; rename the file",
            truncate_chars(&name, 80),
            bad
        )),
        None => Ok(()),
    }
}

/// latexmk with the working directory, environment and `-norc` every call
/// shares. The caller appends its flags and then `target_arg`.
fn latexmk_command(toolchain: &TexToolchain, root_abs: &Path) -> Result<Command, String> {
    // Checked here as well as when the build is planned: this is the one place
    // the name reaches latexmk.
    check_root_name(root_abs)?;
    let Some(dir) = root_abs.parent().filter(|_| root_abs.file_name().is_some()) else {
        return Err(format!(
            "{TEX_BUILD_FAILED}: invalid root path {}",
            root_abs.display()
        ));
    };
    let mut cmd = Command::new(&toolchain.latexmk);
    cmd.current_dir(dir)
        .env("PATH", &toolchain.child_path)
        // TeX wraps log lines at 79 columns by default, which splits the
        // `file:line: message` lines that `extract_first_error` looks for.
        .env("max_print_line", "10000")
        .env("error_line", "254")
        .env("half_error_line", "238")
        .stdin(Stdio::null())
        // No rc files: they are Perl that latexmk executes, and they can move
        // the PDF or change the engine behind our back.
        .arg("-norc");
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    Ok(cmd)
}

/// The root file as `./name`, so a name that starts with a dash is not read
/// as an option.
fn target_arg(root_abs: &Path) -> OsString {
    let mut target = OsString::from("./");
    if let Some(name) = root_abs.file_name() {
        target.push(name);
    }
    target
}

/// Waits for `child` until `deadline`. Returns `None` after killing its
/// process group on timeout.
fn wait_with_deadline(child: &mut std::process::Child, deadline: Instant) -> Option<ExitStatus> {
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(POLL_INTERVAL),
            Ok(None) | Err(_) => {
                kill_process_group(child.id());
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// Drains `reader` on a thread, keeping the last `OUTPUT_TAIL_BYTES`. The
/// receiver fires at end of stream.
fn spawn_tail_reader<R: Read + Send + 'static>(
    mut reader: R,
) -> (Arc<Mutex<Vec<u8>>>, mpsc::Receiver<()>) {
    let buffer = Arc::new(Mutex::new(Vec::new()));
    let (done_tx, done_rx) = mpsc::channel();
    let shared = Arc::clone(&buffer);
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let mut buf = shared.lock().unwrap_or_else(|p| p.into_inner());
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.len() > 2 * OUTPUT_TAIL_BYTES {
                        let cut = buf.len() - OUTPUT_TAIL_BYTES;
                        buf.drain(..cut);
                    }
                }
            }
        }
        let _ = done_tx.send(());
    });
    (buffer, done_rx)
}

struct RunOutcome {
    /// `None` when the build was killed at the deadline.
    status: Option<ExitStatus>,
    output: String,
    started: SystemTime,
    elapsed: Duration,
}

fn run_latexmk(
    plan: &TexBuildPlan,
    toolchain: &TexToolchain,
    guard: &TexBuildGuard,
    timeout: Duration,
) -> Result<RunOutcome, String> {
    let mut cmd = latexmk_command(toolchain, &plan.root_abs)?;
    cmd.arg(plan.engine.latexmk_flag())
        .args([
            "-interaction=nonstopmode",
            "-halt-on-error",
            "-file-line-error",
        ])
        .arg(target_arg(&plan.root_abs))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let started = SystemTime::now();
    let clock = Instant::now();
    let mut child = cmd.spawn().map_err(|e| {
        format!(
            "{TEX_BUILD_FAILED}: could not start {}: {e}",
            toolchain.latexmk.display()
        )
    })?;
    guard.set_running(Some(RunningBuild {
        pgid: child.id(),
        started,
        root_abs: plan.root_abs.clone(),
        toolchain: toolchain.clone(),
    }));

    let readers: Vec<_> = [
        child.stdout.take().map(spawn_tail_reader),
        child.stderr.take().map(spawn_tail_reader),
    ]
    .into_iter()
    .flatten()
    .collect();

    let status = wait_with_deadline(&mut child, clock + timeout);
    // The PID can be reused once the child is reaped; stop advertising it.
    guard.set_running(None);

    let grace_end = Instant::now() + READER_GRACE;
    let mut output = String::new();
    for (buffer, done) in &readers {
        let _ = done.recv_timeout(grace_end.saturating_duration_since(Instant::now()));
        let bytes = buffer.lock().unwrap_or_else(|p| p.into_inner());
        output.push_str(&String::from_utf8_lossy(&bytes));
        output.push('\n');
    }

    Ok(RunOutcome {
        status,
        output,
        started,
        elapsed: clock.elapsed(),
    })
}

fn modified_since(path: &Path, since: SystemTime) -> bool {
    let threshold = since.checked_sub(MTIME_SLACK).unwrap_or(since);
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .map(|mtime| mtime >= threshold)
        .unwrap_or(false)
}

/// A build killed mid-run leaves truncated auxiliary files, and every later
/// build then fails on them ("File ended while scanning use of \@writefile").
/// It also leaves a PDF fragment where the last good PDF was. Runs
/// `latexmk -c`, then deletes the `.aux` files and the output the killed
/// build touched.
fn clean_after_kill(root_abs: &Path, started: SystemTime, toolchain: &TexToolchain) {
    for extension in ["pdf", "xdv"] {
        let output = root_abs.with_extension(extension);
        if modified_since(&output, started) {
            let _ = std::fs::remove_file(&output);
        }
    }
    if let Ok(mut cmd) = latexmk_command(toolchain, root_abs) {
        cmd.arg("-c")
            .arg(target_arg(root_abs))
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        match cmd.spawn() {
            Ok(mut child) => {
                wait_with_deadline(&mut child, Instant::now() + CLEAN_TIMEOUT);
            }
            Err(e) => warn!(error = %e, "latexmk -c failed to start after a killed build"),
        }
    }
    if let Some(dir) = root_abs.parent() {
        sweep_aux_files(dir, started, AUX_SWEEP_DEPTH);
    }
}

fn sweep_aux_files(dir: &Path, started: SystemTime, depth: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            let hidden = entry.file_name().to_string_lossy().starts_with('.');
            if depth > 0 && !hidden {
                sweep_aux_files(&path, started, depth - 1);
            }
        } else if file_type.is_file()
            && path.extension().is_some_and(|e| e == "aux")
            && modified_since(&path, started)
        {
            let _ = std::fs::remove_file(&path);
        }
    }
}

// ── Error extraction ────────────────────────────────────────────────────

/// `file:line: message` as written under `-file-line-error`.
fn is_file_line_error(line: &str) -> bool {
    let mut search_from = 0;
    while let Some(offset) = line[search_from..].find(':') {
        let colon = search_from + offset;
        let rest = &line[colon + 1..];
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        if digits > 0 && rest[digits..].starts_with(": ") {
            let file = &line[..colon];
            let name = file.rsplit('/').next().unwrap_or(file);
            return !file.is_empty() && name.contains('.');
        }
        search_from = colon + 1;
    }
    false
}

fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    let mut out: String = text.chars().take(max).collect();
    out.push('…');
    out
}

/// The first TeX error in a log or in captured output. A package error puts
/// its text on continuation lines (`(fontspec)      The font ...`), which are
/// joined to the first line.
pub fn extract_first_error(text: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    let (index, mut message) = lines.iter().enumerate().find_map(|(i, line)| {
        if let Some(message) = line.strip_prefix("! ") {
            Some((i, message.to_string()))
        } else if is_file_line_error(line) {
            Some((i, line.strip_prefix("./").unwrap_or(line).to_string()))
        } else {
            None
        }
    })?;
    if message.ends_with("Error:") {
        for continuation in lines[index + 1..]
            .iter()
            .map_while(|l| l.strip_prefix('(')?.split_once(')'))
            .map(|(_, text)| text.trim())
            .filter(|text| !text.is_empty())
        {
            message.push(' ');
            message.push_str(continuation);
        }
    }
    Some(message)
}

const PREVIOUS_RUN_FAILED: &str = "gave an error in previous invocation of latexmk";

/// What latexmk itself says went wrong: the lines under its error summary,
/// or else a `Latexmk:` line that names a problem. Covers failures that are
/// not TeX errors (BibTeX, biber, files that never stabilize). The generic
/// "Errors, so I did not complete making targets" is not such a line.
fn latexmk_diagnosis(output: &str) -> Option<String> {
    let summary: Vec<&str> = output
        .lines()
        .skip_while(|l| !l.starts_with("Collected error summary"))
        .skip(1)
        .take_while(|l| l.starts_with(char::is_whitespace) && !l.trim().is_empty())
        .map(str::trim)
        .collect();
    if !summary.is_empty() {
        return Some(summary.join("; "));
    }
    output
        .lines()
        .filter_map(|l| l.trim().strip_prefix("Latexmk: "))
        .find(|l| l.contains("Maximum runs") || l.contains("Filename"))
        .map(str::to_string)
}

struct FailureDetail {
    message: String,
    /// True when the message is a line of the TeX log, so the log is worth
    /// pointing at.
    from_log: bool,
}

fn failure_detail(log: Option<&str>, output: &str, status: ExitStatus) -> FailureDetail {
    let from_log = log.and_then(extract_first_error);
    let found_in_log = from_log.is_some();
    let message = from_log
        .or_else(|| extract_first_error(output))
        .or_else(|| latexmk_diagnosis(output))
        .or_else(|| {
            output
                .lines()
                .map(str::trim)
                .find(|l| {
                    l.contains("command not found") || l.contains("No such file or directory")
                })
                .map(str::to_string)
        })
        .unwrap_or_else(|| match status.code() {
            Some(code) => format!("latexmk exited with code {code}"),
            None => "latexmk was terminated".to_string(),
        });
    FailureDetail {
        message: truncate_chars(&message, MAX_ERROR_CHARS),
        from_log: found_in_log,
    }
}

fn read_log(log_path: &Path) -> Option<String> {
    std::fs::read(log_path)
        .ok()
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
}

/// The log of this run. A log older than the build belongs to an earlier run
/// and is ignored, unless latexmk says it did not run TeX again because that
/// earlier run failed: then the old log is the one that holds the error.
fn log_of_this_run(log_path: &Path, started: SystemTime, output: &str) -> Option<String> {
    if modified_since(log_path, started) || output.contains(PREVIOUS_RUN_FAILED) {
        read_log(log_path)
    } else {
        None
    }
}

fn failure_error(plan: &TexBuildPlan, outcome: &RunOutcome, status: ExitStatus) -> String {
    let log_abs = plan.root_abs.with_extension("log");
    let log = log_of_this_run(&log_abs, outcome.started, &outcome.output);
    let detail = failure_detail(log.as_deref(), &outcome.output, status);
    let hint = match log_abs.file_name() {
        Some(name) if detail.from_log => format!(" (see {})", name.to_string_lossy()),
        _ => String::new(),
    };
    warn!(root = %plan.root_rel, code = ?status.code(), error = %detail.message, "LaTeX build failed");
    format!("{TEX_BUILD_FAILED}: {}{hint}", detail.message)
}

// ── Entry point ─────────────────────────────────────────────────────────

/// Builds `plan` and returns where the PDF is. Blocks until latexmk exits or
/// `timeout` passes, so call it from a blocking task.
pub fn build_pdf(
    registry: &TexBuildRegistry,
    plan: &TexBuildPlan,
    toolchain: Result<TexToolchain, String>,
    timeout: Duration,
) -> Result<TexBuildResultDto, String> {
    let toolchain = toolchain?;
    let guard = registry.begin(&plan.root_abs)?;
    info!(root = %plan.root_rel, engine = plan.engine.name(), latexmk = %toolchain.latexmk.display(), "LaTeX build started");

    let outcome = run_latexmk(plan, &toolchain, &guard, timeout)?;
    let pdf_abs = plan.root_abs.with_extension("pdf");

    let Some(status) = outcome.status else {
        clean_after_kill(&plan.root_abs, outcome.started, &toolchain);
        warn!(root = %plan.root_rel, "LaTeX build timed out");
        return Err(format!(
            "{TEX_BUILD_TIMEOUT}: the build of {} did not finish within {} s and was stopped; its unfinished PDF and auxiliary files were removed",
            plan.root_rel,
            timeout.as_secs()
        ));
    };

    if !status.success() {
        return Err(failure_error(plan, &outcome, status));
    }

    if !pdf_abs.is_file() {
        warn!(root = %plan.root_rel, pdf = %pdf_abs.display(), "LaTeX build produced no PDF");
        return Err(format!(
            "{TEX_PDF_NOT_FOUND}: latexmk finished but {} does not exist",
            pdf_abs.display()
        ));
    }

    let duration_ms = outcome.elapsed.as_millis() as u64;
    info!(root = %plan.root_rel, duration_ms, "LaTeX build finished");
    Ok(TexBuildResultDto {
        pdf_path: Path::new(&plan.root_rel)
            .with_extension("pdf")
            .to_string_lossy()
            .into_owned(),
        pdf_absolute_path: pdf_abs.to_string_lossy().into_owned(),
        engine: plan.engine.name().to_string(),
        duration_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    // ── Magic comments and source reading ───────────────────────────────

    #[test]
    fn magic_root_reads_the_texshop_comment() {
        assert_eq!(
            magic_root("% !TEX root = ../main.tex\n\\section{A}\n").as_deref(),
            Some("../main.tex")
        );
    }

    #[test]
    fn magic_root_accepts_compact_and_mixed_case_forms() {
        assert_eq!(
            magic_root("%!TeX root=main.tex\n").as_deref(),
            Some("main.tex")
        );
    }

    #[test]
    fn magic_root_keeps_spaces_inside_the_value() {
        assert_eq!(
            magic_root("% !TEX root = my book/main file.tex  \n").as_deref(),
            Some("my book/main file.tex")
        );
    }

    #[test]
    fn magic_root_handles_crlf_and_a_byte_order_mark() {
        let content = decode_source(b"\xEF\xBB\xBF% !TEX root = main.tex\r\n\\section{A}\r\n");

        assert_eq!(magic_root(&content).as_deref(), Some("main.tex"));
    }

    #[test]
    fn magic_root_ignores_comments_past_the_first_4_kb() {
        let content = format!(
            "{}\n% !TEX root = late.tex\n",
            "x".repeat(MAGIC_WINDOW_BYTES)
        );

        assert_eq!(magic_root(&content), None);
    }

    #[test]
    fn magic_root_is_absent_without_a_comment_or_a_value() {
        assert_eq!(magic_root("\\documentclass{article}\n"), None);
        assert_eq!(magic_root("% !TEX root =\n"), None);
        assert_eq!(magic_root("% TEX root = main.tex\n"), None);
    }

    #[test]
    fn magic_window_does_not_split_a_multibyte_character() {
        // "é" is two bytes and straddles the 4 KB boundary.
        let content = format!("{}é% tail", "x".repeat(MAGIC_WINDOW_BYTES - 1));

        assert_eq!(magic_window(&content).len(), MAGIC_WINDOW_BYTES - 1);
    }

    #[test]
    fn decode_source_accepts_latin1_bytes() {
        let content = decode_source(b"% !TEX root = main.tex\n\\section{Introdu\xE7\xE3o}\n");

        assert_eq!(magic_root(&content).as_deref(), Some("main.tex"));
        assert!(content.contains("\\section{Introdu"));
    }

    #[test]
    fn has_documentclass_finds_real_and_indented_declarations() {
        assert!(has_documentclass("\\documentclass[12pt]{article}\n"));
        assert!(has_documentclass("% header\n   \\documentclass{book}\n"));
    }

    #[test]
    fn has_documentclass_ignores_comments_and_absence() {
        assert!(!has_documentclass(
            "% \\documentclass{article}\n\\section{A}\n"
        ));
        assert!(!has_documentclass(
            "\\section{A} % \\documentclass{article}\n"
        ));
        assert!(!has_documentclass("\\section{A}\n"));
    }

    #[test]
    fn strip_comment_keeps_an_escaped_percent_sign() {
        assert_eq!(strip_comment("50\\% of it % note"), "50\\% of it ");
    }

    // ── Engine detection ────────────────────────────────────────────────

    #[test]
    fn detect_engine_defaults_to_pdflatex() {
        assert_eq!(
            detect_engine("\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n"),
            TexEngine::PdfLatex
        );
    }

    #[test]
    fn detect_engine_prefers_the_magic_comment_over_packages() {
        let content = "% !TEX program = xelatex\n\\documentclass{article}\n\\directlua{}\n";

        assert_eq!(detect_engine(content), TexEngine::XeLatex);
    }

    #[test]
    fn detect_engine_reads_the_ts_program_form() {
        assert_eq!(
            detect_engine("% !TEX TS-program = LuaLaTeX\n\\documentclass{article}\n"),
            TexEngine::LuaLatex
        );
    }

    #[test]
    fn detect_engine_ignores_an_unknown_program_value() {
        let content = "% !TEX program = arara\n\\documentclass{article}\n\\usepackage{xeCJK}\n";

        assert_eq!(detect_engine(content), TexEngine::XeLatex);
    }

    #[test]
    fn detect_engine_picks_lualatex_for_lua_primitives() {
        let content =
            "\\documentclass{article}\n\\usepackage{xeCJK}\n\\ifLuaTeX\\directlua{x}\\fi\n";

        assert_eq!(detect_engine(content), TexEngine::LuaLatex);
    }

    #[test]
    fn detect_engine_picks_xelatex_for_xetex_only_packages() {
        assert_eq!(
            detect_engine(
                "\\documentclass{article}\n\\usepackage{fontspec}\n\\usepackage{xeCJK}\n"
            ),
            TexEngine::XeLatex
        );
    }

    #[test]
    fn detect_engine_picks_lualatex_for_fontspec_alone() {
        assert_eq!(
            detect_engine("\\documentclass{article}\n\\usepackage{fontspec}\n"),
            TexEngine::LuaLatex
        );
    }

    #[test]
    fn detect_engine_ignores_commented_out_packages() {
        assert_eq!(
            detect_engine("\\documentclass{article}\n% \\usepackage{fontspec}\n"),
            TexEngine::PdfLatex
        );
    }

    #[test]
    fn detect_engine_ignores_the_document_body() {
        let content =
            "\\documentclass{article}\n\\begin{document}\nThe fontspec package.\n\\end{document}\n";

        assert_eq!(detect_engine(content), TexEngine::PdfLatex);
    }

    // ── Error extraction ────────────────────────────────────────────────

    #[test]
    fn extract_first_error_reads_a_file_line_error() {
        let log =
            "This is pdfTeX\n(./main.tex\n./main.tex:3: Undefined control sequence.\nl.3 \\foo\n";

        assert_eq!(
            extract_first_error(log).as_deref(),
            Some("main.tex:3: Undefined control sequence.")
        );
    }

    #[test]
    fn extract_first_error_reads_a_classic_bang_line() {
        assert_eq!(
            extract_first_error("Some text\n! Emergency stop.\n").as_deref(),
            Some("Emergency stop.")
        );
    }

    #[test]
    fn extract_first_error_returns_the_earliest_of_both_forms() {
        let log = "! LaTeX Error: File `x.sty' not found.\n./main.tex:9: Emergency stop.\n";

        assert_eq!(
            extract_first_error(log).as_deref(),
            Some("LaTeX Error: File `x.sty' not found.")
        );
    }

    #[test]
    fn extract_first_error_keeps_colons_inside_the_message() {
        let log = "/usr/local/texlive/2024/a.sty:12: Package x Error: bad: value.\n";

        assert_eq!(
            extract_first_error(log).as_deref(),
            Some("/usr/local/texlive/2024/a.sty:12: Package x Error: bad: value.")
        );
    }

    #[test]
    fn extract_first_error_ignores_lines_that_only_look_similar() {
        let log = "LaTeX Warning: Reference `a' on page 1 undefined on input line 5.\nRun at 12:30: done\nOverfull \\hbox (1.0pt too wide) in paragraph at lines 3--4\n";

        assert_eq!(extract_first_error(log), None);
    }

    #[test]
    fn extract_first_error_survives_non_utf8_logs() {
        let log = String::from_utf8_lossy(b"caf\xE9\n./a.tex:1: Bad \xE9.\n").into_owned();

        assert!(extract_first_error(&log)
            .unwrap()
            .starts_with("a.tex:1: Bad"));
    }

    #[cfg(unix)]
    fn exit_status(code: i32) -> ExitStatus {
        use std::os::unix::process::ExitStatusExt;
        ExitStatus::from_raw(code << 8)
    }

    #[cfg(unix)]
    fn detail(log: Option<&str>, output: &str, code: i32) -> (String, bool) {
        let d = failure_detail(log, output, exit_status(code));
        (d.message, d.from_log)
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_prefers_the_log_over_the_output() {
        assert_eq!(
            detail(
                Some("./main.tex:3: From the log.\n"),
                "./main.tex:9: From the output.\n",
                12
            ),
            ("main.tex:3: From the log.".to_string(), true)
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_falls_back_to_a_tex_error_in_the_output() {
        assert_eq!(
            detail(None, "noise\n./main.tex:9: From the output.\n", 12),
            ("main.tex:9: From the output.".to_string(), false)
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_uses_latexmks_error_summary_when_the_log_has_no_error() {
        let output = "Latexmk: applying rule 'bibtex main'...\nCollected error summary (may duplicate other messages):\n  bibtex main: Bibtex errors: See file 'main.blg'\n  pdflatex: Command for 'pdflatex' gave return code 1\n\nLatexmk: Use the -f option to force complete processing,\n";

        assert_eq!(
            detail(Some("This is pdfTeX\nOutput written on main.pdf\n"), output, 12),
            (
                "bibtex main: Bibtex errors: See file 'main.blg'; pdflatex: Command for 'pdflatex' gave return code 1".to_string(),
                false
            )
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_uses_a_latexmk_line_that_names_the_problem() {
        // stdout comes first in the captured output and carries the generic line.
        let output = "Latexmk: This is Latexmk\nLatexmk: Errors, so I did not complete making targets\nLatexmk: Maximum runs of pdflatex reached without getting stable files\n";

        assert_eq!(
            detail(None, output, 12).0,
            "Maximum runs of pdflatex reached without getting stable files"
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_reports_a_missing_engine_command() {
        let output = "Latexmk: applying rule\nsh: lualatex: command not found\n";

        assert_eq!(
            detail(None, output, 12).0,
            "sh: lualatex: command not found"
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_reports_the_exit_code_when_nothing_else_is_known() {
        assert_eq!(
            detail(None, "latexmk after you've corrected the files.\n", 10),
            ("latexmk exited with code 10".to_string(), false)
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_detail_is_truncated_to_300_characters() {
        let log = format!("! {}\n", "é".repeat(500));

        let (message, _) = detail(Some(&log), "", 12);

        assert_eq!(message.chars().count(), MAX_ERROR_CHARS + 1);
        assert!(message.ends_with('…'));
    }

    #[test]
    fn extract_first_error_joins_the_continuation_lines_of_a_package_error() {
        let log = "./main.tex:4: Package fontspec Error:\n(fontspec)                The font \"No Such Font\" cannot be found; this\n(fontspec)                may be a typo.\n\nSee the fontspec package documentation.\n";

        assert_eq!(
            extract_first_error(log).as_deref(),
            Some("main.tex:4: Package fontspec Error: The font \"No Such Font\" cannot be found; this may be a typo.")
        );
    }

    #[test]
    fn log_of_this_run_ignores_a_log_older_than_the_build() {
        let dir = TempDir::new().unwrap();
        let log = dir.path().join("main.log");
        std::fs::write(&log, "./main.tex:3: Old error.\n").unwrap();

        let before = SystemTime::now() - Duration::from_secs(60);
        let after = SystemTime::now() + Duration::from_secs(60);

        assert!(log_of_this_run(&log, before, "").is_some());
        assert!(log_of_this_run(&log, after, "").is_none());
        assert!(log_of_this_run(&dir.path().join("missing.log"), before, "").is_none());
    }

    #[test]
    fn log_of_this_run_keeps_an_old_log_when_latexmk_did_not_rerun_tex() {
        let dir = TempDir::new().unwrap();
        let log = dir.path().join("main.log");
        std::fs::write(&log, "./main.tex:3: Old error.\n").unwrap();
        let after = SystemTime::now() + Duration::from_secs(60);
        let output = "Latexmk: Nothing to do for './main.tex'.\nCollected error summary (may duplicate other messages):\n  pdflatex: gave an error in previous invocation of latexmk.\n";

        assert!(log_of_this_run(&log, after, output).is_some());
    }

    #[test]
    fn check_root_name_refuses_characters_latexmk_cannot_be_given() {
        for name in [
            "a`touch x`.tex",
            "cost $5.tex",
            "fifty%.tex",
            "a~b.tex",
            "a\"b.tex",
            "a\\b.tex",
            "a\nb.tex",
        ] {
            let err = check_root_name(&Path::new("/ws").join(name)).unwrap_err();
            assert!(err.starts_with("TEX_ROOT_INVALID: "), "{name}: {err}");
        }
    }

    #[test]
    fn check_root_name_accepts_ordinary_punctuation_and_accents() {
        for name in [
            "main.tex",
            "-dash.tex",
            "capítulo um (v2) & more; ok!.tex",
            "it's #1.tex",
        ] {
            assert!(
                check_root_name(&Path::new("/ws").join(name)).is_ok(),
                "{name}"
            );
        }
    }

    // ── Toolchain discovery ─────────────────────────────────────────────

    #[cfg(unix)]
    fn write_executable(path: &Path, content: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, content).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn find_latexmk_uses_the_path_entry_first() {
        let on_path = TempDir::new().unwrap();
        let extra = TempDir::new().unwrap();
        write_executable(&on_path.path().join("latexmk"), "#!/bin/sh\n");
        write_executable(&extra.path().join("latexmk"), "#!/bin/sh\n");

        let toolchain = find_latexmk(
            Some(on_path.path().as_os_str()),
            &[extra.path().to_path_buf()],
        )
        .unwrap();

        assert_eq!(toolchain.latexmk, on_path.path().join("latexmk"));
    }

    #[cfg(unix)]
    #[test]
    fn find_latexmk_falls_back_to_the_extra_dirs_and_puts_its_dir_first_on_the_child_path() {
        let on_path = TempDir::new().unwrap();
        let extra = TempDir::new().unwrap();
        write_executable(&extra.path().join("latexmk"), "#!/bin/sh\n");

        let toolchain = find_latexmk(
            Some(on_path.path().as_os_str()),
            &[extra.path().to_path_buf()],
        )
        .unwrap();

        assert_eq!(toolchain.latexmk, extra.path().join("latexmk"));
        let child_dirs: Vec<PathBuf> = std::env::split_paths(&toolchain.child_path).collect();
        assert_eq!(
            child_dirs,
            vec![extra.path().to_path_buf(), on_path.path().to_path_buf()]
        );
    }

    #[cfg(unix)]
    #[test]
    fn find_latexmk_skips_directories_and_non_executable_files() {
        let with_dir = TempDir::new().unwrap();
        let with_plain_file = TempDir::new().unwrap();
        let good = TempDir::new().unwrap();
        std::fs::create_dir(with_dir.path().join("latexmk")).unwrap();
        std::fs::write(with_plain_file.path().join("latexmk"), "#!/bin/sh\n").unwrap();
        write_executable(&good.path().join("latexmk"), "#!/bin/sh\n");
        let path_env =
            std::env::join_paths([with_dir.path(), with_plain_file.path(), good.path()]).unwrap();

        let toolchain = find_latexmk(Some(&path_env), &[]).unwrap();

        assert_eq!(toolchain.latexmk, good.path().join("latexmk"));
    }

    #[test]
    fn find_latexmk_reports_the_searched_directories_when_missing() {
        let empty = TempDir::new().unwrap();

        let err = find_latexmk(None, &[empty.path().to_path_buf()]).unwrap_err();

        assert!(err.starts_with("TEX_ENGINE_NOT_FOUND: "));
        assert!(err.contains(&empty.path().display().to_string()));
    }

    // ── Registry ────────────────────────────────────────────────────────

    #[test]
    fn registry_rejects_a_second_build_of_the_same_root() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("main.tex");
        std::fs::write(&root, "").unwrap();
        let registry = TexBuildRegistry::default();

        let _first = registry.begin(&root).unwrap();
        let second = registry.begin(&root);

        assert!(second.err().unwrap().starts_with("TEX_BUILD_IN_PROGRESS: "));
    }

    #[test]
    fn registry_accepts_another_root_and_the_same_root_after_the_guard_drops() {
        let dir = TempDir::new().unwrap();
        let a = dir.path().join("a.tex");
        let b = dir.path().join("b.tex");
        std::fs::write(&a, "").unwrap();
        std::fs::write(&b, "").unwrap();
        let registry = TexBuildRegistry::default();

        let first = registry.begin(&a).unwrap();
        assert!(registry.begin(&b).is_ok());
        drop(first);

        assert!(registry.begin(&a).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn registry_treats_symlink_aliases_as_one_root() {
        let dir = TempDir::new().unwrap();
        std::fs::create_dir(dir.path().join("real")).unwrap();
        std::fs::write(dir.path().join("real/main.tex"), "").unwrap();
        std::os::unix::fs::symlink(dir.path().join("real"), dir.path().join("alias")).unwrap();
        let registry = TexBuildRegistry::default();

        let _first = registry.begin(&dir.path().join("real/main.tex")).unwrap();

        assert!(registry.begin(&dir.path().join("alias/main.tex")).is_err());
    }

    // ── Process tests with a stub latexmk ───────────────────────────────

    #[cfg(unix)]
    mod stub {
        use super::*;

        /// A project directory with `main.tex`, a stub `latexmk` and a
        /// directory where the stub records what it saw.
        struct Fixture {
            _dir: TempDir,
            project: PathBuf,
            records: PathBuf,
            toolchain: TexToolchain,
            plan: TexBuildPlan,
        }

        /// `body` runs after the stub has recorded its arguments. A `-c` call
        /// (cleanup after a kill) only records itself and exits.
        fn fixture(body: &str) -> Fixture {
            let dir = TempDir::new().unwrap();
            let project = dir.path().join("project");
            let bin = dir.path().join("bin");
            let records = dir.path().join("records");
            for d in [&project, &bin, &records] {
                std::fs::create_dir(d).unwrap();
            }
            std::fs::write(project.join("main.tex"), "\\documentclass{article}\n").unwrap();
            let script = format!(
                "#!/bin/sh\n[ \"$1\" = \"--warm\" ] && exit 0\nREC='{rec}'\nfor a in \"$@\"; do if [ \"$a\" = \"-c\" ]; then echo cleaned > \"$REC/clean\"; exit 0; fi; done\nprintf '%s\\n' \"$@\" > \"$REC/argv\"\npwd -P > \"$REC/cwd\"\nprintf '%s' \"$PATH\" > \"$REC/path\"\nprintf '%s' \"$max_print_line\" > \"$REC/max_print_line\"\n{body}\n",
                rec = records.display(),
            );
            write_executable(&bin.join("latexmk"), &script);
            // The first run of a new executable is slow on macOS (about 125 ms,
            // and serialized across processes), which would eat into the short
            // deadlines some tests use.
            Command::new(bin.join("latexmk"))
                .arg("--warm")
                .status()
                .unwrap();
            let toolchain = find_latexmk(
                Some(
                    std::env::join_paths([bin.as_path(), Path::new("/usr/bin"), Path::new("/bin")])
                        .unwrap()
                        .as_os_str(),
                ),
                &[],
            )
            .unwrap();
            let plan = TexBuildPlan {
                root_rel: "project/main.tex".to_string(),
                root_abs: project.join("main.tex"),
                engine: TexEngine::LuaLatex,
            };
            Fixture {
                _dir: dir,
                project,
                records,
                toolchain,
                plan,
            }
        }

        impl Fixture {
            fn build(
                &self,
                registry: &TexBuildRegistry,
                timeout: Duration,
            ) -> Result<TexBuildResultDto, String> {
                build_pdf(registry, &self.plan, Ok(self.toolchain.clone()), timeout)
            }

            fn record(&self, name: &str) -> String {
                std::fs::read_to_string(self.records.join(name)).unwrap()
            }
        }

        fn process_exists(pid: &str) -> bool {
            Command::new("/bin/kill")
                .args(["-0", pid.trim()])
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }

        fn wait_until(limit: Duration, mut condition: impl FnMut() -> bool) -> bool {
            let end = Instant::now() + limit;
            while Instant::now() < end {
                if condition() {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            condition()
        }

        const LONG: Duration = Duration::from_secs(30);

        #[test]
        fn a_successful_build_returns_the_pdf_and_runs_latexmk_as_specified() {
            let fx = fixture("touch main.pdf");
            let registry = TexBuildRegistry::default();

            let result = fx.build(&registry, LONG).unwrap();

            assert_eq!(result.pdf_path, "project/main.pdf");
            assert_eq!(
                result.pdf_absolute_path,
                fx.project.join("main.pdf").to_string_lossy()
            );
            assert_eq!(result.engine, "lualatex");
            assert_eq!(
                fx.record("argv").lines().collect::<Vec<_>>(),
                vec![
                    "-norc",
                    "-lualatex",
                    "-interaction=nonstopmode",
                    "-halt-on-error",
                    "-file-line-error",
                    "./main.tex"
                ]
            );
            assert_eq!(
                PathBuf::from(fx.record("cwd").trim()),
                std::fs::canonicalize(&fx.project).unwrap()
            );
            let bin_dir = fx
                .toolchain
                .latexmk
                .parent()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            assert!(fx.record("path").starts_with(&bin_dir));
            assert_eq!(fx.record("max_print_line"), "10000");
            assert!(registry.begin(&fx.plan.root_abs).is_ok());
        }

        #[test]
        fn a_failed_build_reports_the_first_error_of_the_fresh_log() {
            let fx = fixture(
                "printf './main.tex:3: Undefined control sequence.\\n' > main.log\necho 'latexmk after you have corrected the files.'\nexit 12",
            );

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert_eq!(
                err,
                "TEX_BUILD_FAILED: main.tex:3: Undefined control sequence. (see main.log)"
            );
        }

        #[test]
        fn a_failed_build_ignores_a_log_left_by_an_earlier_run() {
            let fx = fixture("echo 'sh: lualatex: command not found' >&2\nexit 12");
            let log = fx.project.join("main.log");
            std::fs::write(&log, "./main.tex:3: Stale error.\n").unwrap();
            std::fs::File::options()
                .write(true)
                .open(&log)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(3600))
                .unwrap();

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert_eq!(err, "TEX_BUILD_FAILED: sh: lualatex: command not found");
        }

        #[test]
        fn a_second_build_of_an_unchanged_failing_document_still_reports_the_tex_error() {
            let fx = fixture(
                "echo \"Latexmk: Nothing to do for './main.tex'.\"\necho 'Collected error summary (may duplicate other messages):'\necho '  pdflatex: gave an error in previous invocation of latexmk.'\nexit 12",
            );
            let log = fx.project.join("main.log");
            std::fs::write(&log, "./main.tex:3: Undefined control sequence.\n").unwrap();
            std::fs::File::options()
                .write(true)
                .open(&log)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(3600))
                .unwrap();

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert_eq!(
                err,
                "TEX_BUILD_FAILED: main.tex:3: Undefined control sequence. (see main.log)"
            );
        }

        #[test]
        fn a_bibtex_failure_reports_latexmks_summary_without_pointing_at_the_tex_log() {
            let fx = fixture(
                "printf 'This is pdfTeX\\nOutput written on main.pdf\\n' > main.log\necho 'Collected error summary (may duplicate other messages):'\necho \"  bibtex main: Bibtex errors: See file 'main.blg'\"\nexit 12",
            );

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert_eq!(
                err,
                "TEX_BUILD_FAILED: bibtex main: Bibtex errors: See file 'main.blg'"
            );
        }

        #[test]
        fn a_root_name_with_a_backtick_is_refused_before_latexmk_runs() {
            let fx = fixture("touch main.pdf");
            let root = fx.project.join("a`touch PWNED`.tex");
            std::fs::write(&root, "\\documentclass{article}\n").unwrap();
            let plan = TexBuildPlan {
                root_rel: "project/a`touch PWNED`.tex".to_string(),
                root_abs: root,
                engine: TexEngine::PdfLatex,
            };
            let registry = TexBuildRegistry::default();

            let err = build_pdf(&registry, &plan, Ok(fx.toolchain.clone()), LONG).unwrap_err();

            assert!(err.starts_with("TEX_ROOT_INVALID: "), "{err}");
            assert!(!fx.records.join("argv").exists());
            assert!(!fx.project.join("PWNED").exists());
            assert!(registry.begin(&plan.root_abs).is_ok());
        }

        #[test]
        fn a_failed_build_without_any_error_line_reports_the_exit_code() {
            let fx = fixture("exit 10");

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert_eq!(err, "TEX_BUILD_FAILED: latexmk exited with code 10");
        }

        #[test]
        fn exit_zero_without_a_pdf_is_an_error() {
            let fx = fixture("exit 0");

            let err = fx.build(&TexBuildRegistry::default(), LONG).unwrap_err();

            assert!(err.starts_with("TEX_PDF_NOT_FOUND: "), "{err}");
            assert!(err.contains("main.pdf"));
        }

        #[test]
        fn a_latexmk_that_cannot_be_started_fails_and_frees_the_root() {
            let fx = fixture("touch main.pdf");
            std::fs::remove_file(&fx.toolchain.latexmk).unwrap();
            let registry = TexBuildRegistry::default();

            let err = fx.build(&registry, LONG).unwrap_err();

            assert!(
                err.starts_with("TEX_BUILD_FAILED: could not start "),
                "{err}"
            );
            assert!(registry.begin(&fx.plan.root_abs).is_ok());
        }

        #[test]
        fn a_missing_toolchain_is_reported_without_claiming_the_root() {
            let fx = fixture("touch main.pdf");
            let registry = TexBuildRegistry::default();

            let err = build_pdf(
                &registry,
                &fx.plan,
                Err("TEX_ENGINE_NOT_FOUND: nope".to_string()),
                LONG,
            )
            .unwrap_err();

            assert_eq!(err, "TEX_ENGINE_NOT_FOUND: nope");
            assert!(!fx.records.join("argv").exists());
            assert!(registry.begin(&fx.plan.root_abs).is_ok());
        }

        #[test]
        fn a_second_build_of_a_running_root_is_rejected() {
            let fx = fixture("touch main.pdf");
            let registry = TexBuildRegistry::default();
            let _held = registry.begin(&fx.plan.root_abs).unwrap();

            let err = fx.build(&registry, LONG).unwrap_err();

            assert!(err.starts_with("TEX_BUILD_IN_PROGRESS: "), "{err}");
            assert!(!fx.records.join("argv").exists());
        }

        #[test]
        fn a_timeout_kills_the_process_tree_and_removes_truncated_aux_files() {
            let fx = fixture(
                "echo $$ > \"$REC/pid\"\nprintf 'PDF fragment' > main.pdf\nprintf '\\\\relax\\n\\\\@writefile{toc}{' > main.aux\nmkdir -p sections && printf '\\\\relax' > sections/one.aux\nsleep 60 &\necho $! > \"$REC/child_pid\"\nwait",
            );
            std::fs::write(fx.project.join("old.aux"), "\\relax\n").unwrap();
            std::fs::File::options()
                .write(true)
                .open(fx.project.join("old.aux"))
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(3600))
                .unwrap();
            let registry = TexBuildRegistry::default();
            let clock = Instant::now();

            let err = fx.build(&registry, Duration::from_secs(2)).unwrap_err();

            assert!(err.starts_with("TEX_BUILD_TIMEOUT: "), "{err}");
            assert!(clock.elapsed() < Duration::from_secs(15));
            let pid = fx.record("pid");
            let child_pid = fx.record("child_pid");
            assert!(wait_until(Duration::from_secs(5), || {
                !process_exists(&pid) && !process_exists(&child_pid)
            }));
            assert!(fx.records.join("clean").exists());
            assert!(!fx.project.join("main.aux").exists());
            assert!(!fx.project.join("main.pdf").exists());
            assert!(!fx.project.join("sections/one.aux").exists());
            assert!(fx.project.join("old.aux").exists());
            assert!(registry.begin(&fx.plan.root_abs).is_ok());
        }

        #[test]
        fn a_timeout_keeps_a_pdf_the_killed_build_never_touched() {
            let fx = fixture("sleep 60 &\nwait");
            let pdf = fx.project.join("main.pdf");
            std::fs::write(&pdf, "last good build").unwrap();
            std::fs::File::options()
                .write(true)
                .open(&pdf)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(3600))
                .unwrap();

            let err = fx
                .build(&TexBuildRegistry::default(), Duration::from_secs(1))
                .unwrap_err();

            assert!(err.starts_with("TEX_BUILD_TIMEOUT: "), "{err}");
            assert_eq!(std::fs::read_to_string(&pdf).unwrap(), "last good build");
        }

        #[test]
        fn large_output_does_not_block_the_build() {
            let fx = fixture(
                "i=0\nwhile [ $i -lt 20000 ]; do echo 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'; echo 'yyyyyyyyyyyyyyyyyyyy' >&2; i=$((i+1)); done\ntouch main.pdf",
            );

            let result = fx.build(&TexBuildRegistry::default(), LONG);

            assert!(result.is_ok(), "{result:?}");
        }

        #[test]
        fn a_grandchild_holding_the_pipe_does_not_hang_the_build() {
            let fx = fixture("sleep 20 &\necho $! > \"$REC/child_pid\"\ntouch main.pdf\nexit 0");
            let clock = Instant::now();

            let result = fx.build(&TexBuildRegistry::default(), LONG);

            assert!(result.is_ok(), "{result:?}");
            assert!(clock.elapsed() < Duration::from_secs(10));
            let _ = Command::new("/bin/kill")
                .args(["-KILL", fx.record("child_pid").trim()])
                .status();
        }

        #[test]
        fn kill_all_stops_a_running_build() {
            let fx =
                fixture("echo $$ > \"$REC/pid\"\nprintf 'partial' > main.aux\nsleep 60 &\nwait");
            let registry = TexBuildRegistry::default();
            let handle = {
                let registry = registry.clone();
                let plan = fx.plan.clone();
                let toolchain = fx.toolchain.clone();
                std::thread::spawn(move || build_pdf(&registry, &plan, Ok(toolchain), LONG))
            };
            assert!(wait_until(Duration::from_secs(10), || {
                registry.running_count() == 1 && fx.records.join("pid").exists()
            }));

            registry.kill_all();
            let result = handle.join().unwrap();

            assert!(result.unwrap_err().starts_with("TEX_BUILD_FAILED: "));
            assert!(wait_until(Duration::from_secs(5), || !process_exists(
                &fx.record("pid")
            )));
            assert!(fx.records.join("clean").exists());
            assert!(!fx.project.join("main.aux").exists());
            assert_eq!(registry.running_count(), 0);
        }
    }

    // ── Tests against the real latexmk ──────────────────────────────────
    //
    // These run wherever TeX is installed and skip elsewhere. They look for
    // latexmk the way the packaged app does: with the PATH a macOS GUI app
    // gets, which does not include the TeX directory.

    #[cfg(unix)]
    mod real {
        use super::*;

        fn toolchain() -> Option<TexToolchain> {
            let extra: Vec<PathBuf> = EXTRA_SEARCH_DIRS.iter().map(PathBuf::from).collect();
            let found = find_latexmk(Some(OsStr::new("/usr/bin:/bin:/usr/sbin:/sbin")), &extra);
            if found.is_err() {
                eprintln!("skipped: latexmk is not installed");
            }
            found.ok()
        }

        const MINIMAL: &str =
            "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n";

        fn plan_for(root: &Path) -> TexBuildPlan {
            TexBuildPlan {
                root_rel: root.file_name().unwrap().to_string_lossy().into_owned(),
                root_abs: root.to_path_buf(),
                engine: detect_engine(&read_source(root).unwrap()),
            }
        }

        fn build(
            root: &Path,
            toolchain: TexToolchain,
            timeout: Duration,
        ) -> Result<TexBuildResultDto, String> {
            build_pdf(
                &TexBuildRegistry::default(),
                &plan_for(root),
                Ok(toolchain),
                timeout,
            )
        }

        const LONG: Duration = Duration::from_secs(120);

        #[test]
        fn a_minimal_document_builds_with_pdflatex() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let root = dir.path().join("main.tex");
            std::fs::write(&root, MINIMAL).unwrap();

            let result = build(&root, toolchain, LONG).unwrap();

            assert_eq!(result.engine, "pdflatex");
            assert!(dir.path().join("main.pdf").is_file());
            assert_eq!(result.pdf_path, "main.pdf");
        }

        #[test]
        fn a_document_with_lua_primitives_builds_with_lualatex() {
            let Some(toolchain) = toolchain() else { return };
            if !toolchain.latexmk.with_file_name("lualatex").is_file() {
                eprintln!("skipped: lualatex is not installed");
                return;
            }
            let dir = TempDir::new().unwrap();
            let root = dir.path().join("main.tex");
            std::fs::write(
                &root,
                // The Lua call sits in the preamble, where `detect_engine` looks,
                // and writes to the log instead of typesetting.
                "\\documentclass{article}\n\\usepackage{iftex}\n\\ifLuaTeX\\directlua{texio.write_nl(\"lua ok\")}\\fi\n\\begin{document}\nHello.\n\\end{document}\n",
            )
            .unwrap();

            let result = build(&root, toolchain, Duration::from_secs(300)).unwrap();

            assert_eq!(result.engine, "lualatex");
            assert!(dir.path().join("main.pdf").is_file());
        }

        #[test]
        fn an_undefined_macro_is_reported_with_file_and_line() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let root = dir.path().join("main.tex");
            std::fs::write(
                &root,
                "\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\end{document}\n",
            )
            .unwrap();

            let err = build(&root, toolchain, LONG).unwrap_err();

            assert_eq!(
                err,
                "TEX_BUILD_FAILED: main.tex:3: Undefined control sequence. (see main.log)"
            );
        }

        #[test]
        fn an_error_in_a_long_path_is_not_split_by_log_wrapping() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let name = format!("{}.tex", "a-very-long-file-name-".repeat(5));
            let root = dir.path().join(&name);
            std::fs::write(
                &root,
                "\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\end{document}\n",
            )
            .unwrap();

            let err = build(&root, toolchain, LONG).unwrap_err();

            assert!(
                err.starts_with(&format!(
                    "TEX_BUILD_FAILED: {name}:3: Undefined control sequence."
                )),
                "{err}"
            );
        }

        #[test]
        fn a_root_whose_name_starts_with_a_dash_builds() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let root = dir.path().join("-dash.tex");
            std::fs::write(&root, MINIMAL).unwrap();

            let result = build(&root, toolchain, LONG);

            assert!(result.is_ok(), "{result:?}");
            assert!(dir.path().join("-dash.pdf").is_file());
        }

        #[test]
        fn a_root_in_a_directory_with_spaces_and_accents_builds() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let project = dir.path().join("Meu livro — edição 2");
            std::fs::create_dir(&project).unwrap();
            let root = project.join("capítulo um.tex");
            std::fs::write(&root, MINIMAL).unwrap();

            let result = build(&root, toolchain, LONG);

            assert!(result.is_ok(), "{result:?}");
            assert!(project.join("capítulo um.pdf").is_file());
        }

        #[test]
        fn a_build_stopped_at_the_deadline_does_not_break_the_next_one() {
            let Some(toolchain) = toolchain() else { return };
            let dir = TempDir::new().unwrap();
            let root = dir.path().join("main.tex");
            // Enough sections for TeX to flush part of the `.aux` before the
            // loop: a killed build then leaves it cut off mid-line, which is
            // the state that breaks the next build unless it is cleaned.
            let sections = "\\section{Section}\nText.\\newpage\n".repeat(300);
            let document = |tail: &str| {
                format!(
                    "\\documentclass{{article}}\n\\begin{{document}}\n\\tableofcontents\n{sections}{tail}\n\\end{{document}}\n"
                )
            };
            std::fs::write(&root, document("\\loop\\iftrue\\repeat")).unwrap();

            let err = build(&root, toolchain.clone(), Duration::from_secs(5)).unwrap_err();
            assert!(err.starts_with("TEX_BUILD_TIMEOUT: "), "{err}");
            assert!(!dir.path().join("main.pdf").exists());

            std::fs::write(&root, document("Done.")).unwrap();
            let result = build(&root, toolchain, LONG);

            assert!(result.is_ok(), "{result:?}");
        }
    }
}
