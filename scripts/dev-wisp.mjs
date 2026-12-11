/**
 * Optional local Wisp server for development and testing.
 * Usage: npm run wisp   (then use ws://127.0.0.1:6001/wisp/ in the app)
 *
 * wisp-server-node is test-grade and deprecated upstream; use your own
 * production Wisp server for a public deployment.
 */
import http from "node:http";
import wisp from "wisp-server-node";

const port = Number(process.env.WISP_PORT || 6001);

const server = http.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  response.end(
    `ProxyDock local Wisp server.\nConnect with ws://127.0.0.1:${port}/wisp/\n`,
  );
});

server.on("upgrade", (request, socket, head) => {
  if (!request.url?.startsWith("/wisp")) {
    socket.destroy();
    return;
  }
  wisp.routeRequest(request, socket, head);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`ProxyDock local Wisp server: ws://127.0.0.1:${port}/wisp/`);
});
