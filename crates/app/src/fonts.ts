// Bundled font faces for the font presets in stores/uiStore.ts (FONT_PRESETS).
// The WebView only renders fonts that are installed or declared via @font-face,
// so every preset with a `pkg` field must have its package imported here.
// fontPresets.test.ts enforces this. Files load lazily: a face is fetched only
// when an element actually uses the family.

// Sans-serif
import "@fontsource-variable/inter";
import "@fontsource-variable/inter/wght-italic.css";
import "@fontsource-variable/roboto";
import "@fontsource-variable/roboto/wght-italic.css";
import "@fontsource-variable/open-sans";
import "@fontsource-variable/open-sans/wght-italic.css";
import "@fontsource-variable/source-sans-3";
import "@fontsource-variable/source-sans-3/wght-italic.css";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource-variable/ibm-plex-sans/wght-italic.css";

// Serif
import "@fontsource-variable/lora";
import "@fontsource-variable/lora/wght-italic.css";
import "@fontsource-variable/merriweather";
import "@fontsource-variable/merriweather/wght-italic.css";

// Monospace (Fira Code and Inconsolata ship no italic; the browser slants them)
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "@fontsource-variable/fira-code";
import "@fontsource-variable/source-code-pro";
import "@fontsource-variable/source-code-pro/wght-italic.css";
import "@fontsource-variable/cascadia-code";
import "@fontsource-variable/cascadia-code/wght-italic.css";
import "@fontsource-variable/inconsolata";
import "@fontsource-variable/roboto-mono";
import "@fontsource-variable/roboto-mono/wght-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/400-italic.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/ibm-plex-mono/700.css";
import "@fontsource/ibm-plex-mono/700-italic.css";
import "@fontsource/dejavu-mono/400.css";
import "@fontsource/dejavu-mono/400-italic.css";
import "@fontsource/dejavu-mono/700.css";
import "@fontsource/dejavu-mono/700-italic.css";
import "@fontsource/ubuntu-mono/400.css";
import "@fontsource/ubuntu-mono/400-italic.css";
import "@fontsource/ubuntu-mono/700.css";
import "@fontsource/ubuntu-mono/700-italic.css";
