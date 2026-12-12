import { hostHeaderValidation, originValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import { createServer, type Server, type ServerResponse } from "node:http";

/** The transport's failure policy for an unhandled handler rejection. */
export function respondToHandlerFailure(response: ServerResponse): void {
	if (response.headersSent) {
		response.destroy();
	} else {
		response.writeHead(500).end();
	}
}

/** Returns the bound server so callers and tests can read the port and close it. */
export function serveHttp(factory: () => McpServer, port: number, publicHost?: string): Server {
	const hostnames = ["localhost", "127.0.0.1", ...(publicHost ? [publicHost] : [])];
	const validateHost = hostHeaderValidation(hostnames);
	const validateOrigin = originValidation(hostnames);
	const maxRequestBodySize = 64 * 1024;
	const handler = createMcpHandler(factory, { maxRequestBodySize });
	const handle = toNodeHandler(handler, { maxRequestBodySize });
	const http = createServer({ headersTimeout: 10_000, requestTimeout: 15_000 }, (request, response) => {
		if (!validateHost(request, response) || !validateOrigin(request, response)) {
			return;
		}
		if (request.url !== "/mcp") {
			response.writeHead(404).end();
			return;
		}
		// The SDK rejects the handler on a failed session creation; the policy keeps the response honest.
		void handle(request, response).catch(respondToHandlerFailure.bind(null, response));
	});
	const stop = () => {
		void handler.close().finally(() => {
			http.close();
			http.closeAllConnections();
		});
	};
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	http.once("close", () => {
		process.removeListener("SIGINT", stop);
		process.removeListener("SIGTERM", stop);
	});
	http.listen(port, "127.0.0.1", () => {
		const { port: bound } = http.address() as { port: number; };
		console.error(`MCP listening at http://127.0.0.1:${bound}/mcp`);
	});
	return http;
}
