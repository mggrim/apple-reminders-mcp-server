import Foundation

fputs("[AppleRemindersMCP] Creating transport...\n", stderr)
fflush(stderr)
let transport = StdioTransport()

fputs("[AppleRemindersMCP] Creating store...\n", stderr)
fflush(stderr)
let store = ReminderStore()

fputs("[AppleRemindersMCP] Creating server...\n", stderr)
fflush(stderr)
let server = MCPServer(transport: transport, store: store)

fputs("[AppleRemindersMCP] Starting server...\n", stderr)
fflush(stderr)
await server.run()
