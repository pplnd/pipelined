import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { createServerFactory } from "../src/server.ts";
import type { Snapshot } from "../src/snapshot.ts";
import { respondToHandlerFailure, serveHttp } from "../src/transports/http.ts";

const snapshot: Snapshot = JSON.parse(
	readFileSync(fileURLToPath(new URL("../dist/snapshot.json", import.meta.url)), "utf8"),
);
const initialize = JSON.stringify({
	jsonrpc: "2.0",
	id: 1,
	method: "initialize",
	params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "http-test", version: "1" } },
});

function send(
	port: number,
	options: { method: string; path: string; headers: Record<string, string>; body?: string; },
): Promise<{ status: number; body: string; }> {
	return new Promise((resolve, reject) => {
		const outgoing = request({ host: "127.0.0.1", port, ...options }, (incoming) => {
			let data = "";
			incoming.setEncoding("utf8").on("data", (chunk: string) => {
				data += chunk;
			});
			incoming.on("end", () => resolve({ status: incoming.statusCode ?? 0, body: data }));
		});
		outgoing.on("error", reject);
		if (options.body !== undefined) {
			outgoing.write(options.body);
		}
		outgoing.end();
	});
}

test("http: validates host and origin headers and serves the MCP endpoint", async () => {
	const server = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0);
	await once(server, "listening");
	try {
		const address = server.address();
		assert.ok(address && typeof address === "object");
		const { port } = address;

		const served = await send(port, {
			method: "POST",
			path: "/mcp",
			headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
			body: initialize,
		});
		assert.equal(served.status, 200);
		assert.match(served.body, /"@pplnd\/mcp"/u);

		const wrongPath = await send(port, { method: "GET", path: "/", headers: {} });
		assert.equal(wrongPath.status, 404);

		const spoofedHost = await send(port, {
			method: "POST",
			path: "/mcp",
			headers: { "content-type": "application/json", accept: "application/json", host: "evil.example.com" },
			body: initialize,
		});
		assert.equal(spoofedHost.status, 403);

		const untrustedOrigin = await send(port, {
			method: "POST",
			path: "/mcp",
			headers: { "content-type": "application/json", accept: "application/json", origin: "https://untrusted.invalid" },
			body: initialize,
		});
		assert.equal(untrustedOrigin.status, 403);

		const oversized = await send(port, {
			method: "POST",
			path: "/mcp",
			headers: { "content-type": "application/json", accept: "application/json" },
			body: `{"jsonrpc":"2.0"}${" ".repeat(80 * 1024)}`,
		});
		assert.ok(oversized.status >= 400, String(oversized.status));
	} finally {
		process.emit("SIGINT");
		await once(server, "close");
	}
});

test("http: removes its signal listeners when the server closes on its own", async () => {
	const before = process.listenerCount("SIGINT");
	const server = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0);
	await once(server, "listening");
	assert.equal(process.listenerCount("SIGINT"), before + 1);
	server.close();
	await once(server, "close");
	assert.equal(process.listenerCount("SIGINT"), before);
});

test("http: replies 500 or destroys the connection when the handler fails", async () => {
	const replying = createServer((_request, response) => {
		respondToHandlerFailure(response);
	});
	replying.listen(0);
	await once(replying, "listening");
	const address = replying.address();
	assert.ok(address && typeof address === "object");
	const failed = await send(address.port, { method: "GET", path: "/", headers: {} });
	assert.equal(failed.status, 500);
	replying.close();
	replying.closeAllConnections();
	await once(replying, "close");

	const destroyed = createServer((_request, response) => {
		response.writeHead(200);
		respondToHandlerFailure(response);
	});
	destroyed.listen(0);
	await once(destroyed, "listening");
	const destroyedAddress = destroyed.address();
	assert.ok(destroyedAddress && typeof destroyedAddress === "object");
	await assert.rejects(send(destroyedAddress.port, { method: "GET", path: "/", headers: {} }));
	destroyed.close();
	destroyed.closeAllConnections();
	await once(destroyed, "close");
});

test("http: answers 500 when a session cannot be created", async () => {
	const server = serveHttp(() => {
		throw new Error("boom");
	}, 0);
	await once(server, "listening");
	try {
		const address = server.address();
		assert.ok(address && typeof address === "object");
		const failed = await send(address.port, {
			method: "POST",
			path: "/mcp",
			headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
			body: initialize,
		});
		assert.equal(failed.status, 500);
	} finally {
		server.close();
		server.closeAllConnections();
		await once(server, "close");
	}
});

test("http: accepts a reverse proxy hostname in the header allowlist", async () => {
	const server = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0, "proxy.example.com");
	await once(server, "listening");
	try {
		const address = server.address();
		assert.ok(address && typeof address === "object");
		const served = await send(address.port, {
			method: "POST",
			path: "/mcp",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				origin: "https://proxy.example.com",
			},
			body: initialize,
		});
		assert.equal(served.status, 200);
	} finally {
		server.close();
		server.closeAllConnections();
		await once(server, "close");
	}
});

test("http: a bind failure reports through the error policy instead of crashing", async () => {
	const first = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0);
	await once(first, "listening");
	const address = first.address();
	assert.ok(address && typeof address === "object");
	let resolveFailure: (error: Error) => void = () => {};
	const failure = new Promise<Error>((resolve) => {
		resolveFailure = resolve;
	});
	serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), address.port, undefined, resolveFailure);
	try {
		const error = await failure;
		assert.equal(error.message.includes("EADDRINUSE"), true);
	} finally {
		first.close();
		first.closeAllConnections();
	}
});

test("http: the default listen-error policy logs and marks the exit code", async () => {
	const first = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0);
	await once(first, "listening");
	const address = first.address();
	assert.ok(address && typeof address === "object");
	const messages: unknown[] = [];
	const originalError = console.error;
	const originalCode = process.exitCode;

	console.error = (...args: unknown[]) => {
		messages.push(args[0]);
	};
	process.exitCode = 0;
	const second = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), address.port);
	await once(second, "error");
	await new Promise((resolve) => setTimeout(resolve, 0));
	console.error = originalError;

	assert.equal(messages.some((message) => String(message).includes("EADDRINUSE")), true);
	assert.equal(process.exitCode, 2);
	process.exitCode = originalCode;
	first.close();
	first.closeAllConnections();
});

test("http: SIGINT while the server is already closing does not close twice", async () => {
	const server = serveHttp(createServerFactory(snapshot, "test", { kind: "http" }), 0);
	await once(server, "listening");
	const closed = once(server, "close");

	server.close();
	process.emit("SIGINT");
	await closed;

	assert.equal(server.listening, false);
});
