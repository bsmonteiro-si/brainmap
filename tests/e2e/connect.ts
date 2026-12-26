/**
 * Helper for test files to connect to the running E2E app instance.
 * The globalSetup writes the socket path to .e2e-socket-path.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { E2EClient } from "./client.js";

let sharedClient: E2EClient | null = null;

/**
 * Get a connected E2EClient. Reuses a single connection across all tests
 * in the same worker process.
 */
export async function getClient(): Promise<E2EClient> {
  if (sharedClient) return sharedClient;

  const socketPathFile = path.join(import.meta.dirname, ".e2e-socket-path");
  if (!fs.existsSync(socketPathFile)) {
    throw new Error(
      "Socket path file not found. Did globalSetup run successfully?",
    );
  }

  const socketPath = fs.readFileSync(socketPathFile, "utf-8").trim();
  const client = new E2EClient(socketPath);
  await client.connect();
  await keepFramesRunning(client);
  sharedClient = client;
  return client;
}

/**
 * WebKit stops requestAnimationFrame while another window covers the app, and
 * CodeMirror applies scroll positions and measures in a frame. Fall back to a
 * timer when a frame does not come, so specs do not depend on what is on screen.
 */
async function keepFramesRunning(client: E2EClient): Promise<void> {
  await client.executeJs(`
    (function() {
      if (window.__e2eFrames) return 'ALREADY';
      window.__e2eFrames = true;
      var requestFrame = window.requestAnimationFrame.bind(window);
      var cancelFrame = window.cancelAnimationFrame.bind(window);
      var timers = new Map();
      window.requestAnimationFrame = function(callback) {
        var id = requestFrame(run);
        timers.set(id, setTimeout(function() { cancelFrame(id); run(performance.now()); }, 100));
        function run(time) {
          clearTimeout(timers.get(id));
          timers.delete(id);
          callback(time);
        }
        return id;
      };
      window.cancelAnimationFrame = function(id) {
        clearTimeout(timers.get(id));
        timers.delete(id);
        cancelFrame(id);
      };
      return 'INSTALLED';
    })()
  `);
}
