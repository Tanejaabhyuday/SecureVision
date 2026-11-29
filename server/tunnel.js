import http from "node:http";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// Reserve the upstream port first so the tunnel can only reach this application.
export async function openTunnel(makeApp, onClose) {
  let handler, agent;
  const upstream = http.createServer((req, res) => {
    if (handler) return handler(req, res);
    res.writeHead(503);
    res.end("TrustPass is starting.");
  });
  await new Promise((resolve, reject) =>
    upstream.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const stop = () => {
    agent?.kill();
    upstream.close();
    handler?.locals.close();
    handler = null;
  };
  try {
    const address = "http://127.0.0.1:" + upstream.address().port;
    agent = spawn(
      "ngrok",
      ["http", address, "--inspect=false", "--log=stdout", "--log-format=json"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const origin = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              "ngrok took too long to connect. Check the network and ngrok account.",
            ),
          ),
        45000,
      );
      let lastError = "";
      function finish(fn, value) {
        clearTimeout(timer);
        fn(value);
      }
      createInterface({ input: agent.stdout }).on("line", (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        if (event.err)
          lastError =
            String(event.err).match(/ERR_NGROK_\d+/)?.[0] ||
            "Connection failed";
        if (event.msg === "started tunnel" && event.url?.startsWith("https://"))
          finish(resolve, new URL(event.url).origin);
      });
      agent.stderr.on("data", (data) => {
        lastError = String(data).match(/ERR_NGROK_\d+/)?.[0] || lastError;
      });
      agent.once("error", (e) =>
        finish(reject, new Error("Cannot start ngrok: " + e.message)),
      );
      agent.once("exit", () => {
        finish(reject, new Error("ngrok stopped. " + lastError));
        if (handler) {
          stop();
          onClose();
        }
      });
    });
    handler = makeApp(origin);
    return { origin, stop };
  } catch (e) {
    stop();
    throw e;
  }
}
