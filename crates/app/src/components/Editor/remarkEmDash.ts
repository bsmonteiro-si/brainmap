import type { Blockquote, Root } from "mdast";
import type { VFile } from "vfile";
import { EM_DASH, findEmDashes } from "../../utils/emDash";

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const HYPHENS_RE = /-{2,}/g;

/** Remark plugin that shows `--` as an em dash. Only `text` nodes change, so
 * code, URLs and HTML stay as written. The source line decides which hyphens
 * are a dash, as in the edit view. Run it after `remarkCalloutMerge`, and
 * before `remarkInlineSource`, which turns citations into HTML. */
export function remarkEmDash() {
  return (tree: Root, file: VFile) => {
    const source = String(file);
    if (!source.includes("--")) return;
    const dashes = new Set<number>();
    let lineStart = 0;
    for (const line of source.split("\n")) {
      for (const at of findEmDashes(line)) dashes.add(lineStart + at);
      lineStart += line.length + 1;
    }
    if (dashes.size > 0) visit(tree as Node, source, dashes);
  };
}

function visit(node: Node, source: string, dashes: Set<number>) {
  if (node.type === "text") showDashes(node, source, dashes);
  else if (!isMathCallout(node)) node.children?.forEach((child) => visit(child, source, dashes));
}

function showDashes(node: Node, source: string, dashes: Set<number>) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return;
  // The node's text can differ from its source (quote markers, entities), but
  // has the same runs of hyphens, unless one of them is escaped.
  const runs = [...source.slice(start, end).matchAll(HYPHENS_RE)].map((m) => start + m.index);
  if (runs.length !== [...node.value!.matchAll(HYPHENS_RE)].length) return;
  let i = 0;
  node.value = node.value!.replace(HYPHENS_RE, (run) => (dashes.has(runs[i++]) ? EM_DASH : run));
}

/** Its body is LaTeX, where `--` is not punctuation. */
function isMathCallout(node: Node): boolean {
  if (node.type !== "blockquote") return false;
  const first = (node as Blockquote).children[0];
  const text = first?.type === "paragraph" ? first.children[0] : undefined;
  return text?.type === "text" && /^\[!math\]/.test(text.value);
}
