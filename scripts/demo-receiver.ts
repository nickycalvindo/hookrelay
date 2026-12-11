import { createServer } from "node:http";

// Fails ~40% of requests with 500 so the worker's retries are visible.
const FAILURE_RATE = 0.4;
const port = Number(process.env["PORT"] ?? 4000);

createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const fail = Math.random() < FAILURE_RATE;
    console.log(
      `${new Date().toISOString()} ${req.method} ${req.url} webhook-id=${req.headers["webhook-id"] ?? "-"} -> ${fail ? 500 : 200}`,
    );
    res.writeHead(fail ? 500 : 200, { "content-type": "text/plain" });
    res.end(fail ? "simulated failure" : "ok");
  });
}).listen(port, () => {
  console.log(`demo-receiver listening on :${port}`);
});
