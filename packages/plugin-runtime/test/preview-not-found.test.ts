import http from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"
import { createServer } from "vite"
import react from "@vitejs/plugin-react"
import { antidraw } from "@antidrawapp/runtime/plugin"

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture")

test("preview requests for missing components return 404", async () => {
  const server = await createServer({
    root: fixture,
    configFile: false,
    logLevel: "silent",
    plugins: [react(), ...antidraw()],
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true, entries: [] },
  })
  const httpServer = http.createServer(server.middlewares)
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve))
  try {
    const { port } = httpServer.address() as AddressInfo
    const get = async (pathname: string) => {
      const response = await fetch(`http://127.0.0.1:${port}${pathname}`)
      return { status: response.status, body: await response.text() }
    }
    const sentinel = await Promise.all([
      get("/preview?componentName=Card"),
      get("/preview?componentName=Hero%20Card"),
      get("/preview"),
    ])
    const missing = await get("/preview?componentName=Nope")
    expect({
      sentinel: sentinel.map((response) => response.status),
      missing: { status: missing.status, body: missing.body.trim() },
    }).toEqual({
      sentinel: [200, 200, 200],
      missing: { status: 404, body: 'Component "Nope" not found' },
    })
  } finally {
    await new Promise<void>((resolve, reject) => httpServer.close((error) => (error ? reject(error) : resolve())))
    await server.close()
  }
})
