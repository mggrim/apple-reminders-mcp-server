import Foundation

let transport = StdioTransport()
let server = MCPServer(transport: transport)
await server.run()
