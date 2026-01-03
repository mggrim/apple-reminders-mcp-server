import Foundation

let transport = StdioTransport()
let store = ReminderStore()
let server = MCPServer(transport: transport, store: store)
await server.run()
