import Foundation

actor MCPServer {
    private let transport: StdioTransport
    private var initialized = false
    private let protocolVersion = "2025-11-25"
    private let serverInfo = ["name": "apple-reminders-mcp", "version": "1.0.0"]

    init(transport: StdioTransport) {
        self.transport = transport
    }

    func run() async {
        await transport.log("Server starting...")

        while true {
            do {
                guard let request = try await transport.readMessage() else {
                    await transport.log("Connection closed")
                    break
                }

                let response = await handleRequest(request)
                if let response = response {
                    try await transport.writeMessage(response)
                }
            } catch {
                await transport.log("Error: \(error)")
                break
            }
        }
    }

    private func handleRequest(_ request: JSONRPCRequest) async -> JSONRPCResponse? {
        // Notifications (no id) don't get responses
        guard let id = request.id else {
            await handleNotification(request)
            return nil
        }

        switch request.method {
        case "initialize":
            return handleInitialize(id: id, params: request.params)
        case "ping":
            return .success(id: id, result: [:] as [String: Any])
        case "tools/list":
            return handleToolsList(id: id)
        case "tools/call":
            return await handleToolsCall(id: id, params: request.params)
        default:
            return .error(id: id, code: -32601, message: "Method not found: \(request.method)")
        }
    }

    private func handleNotification(_ request: JSONRPCRequest) async {
        switch request.method {
        case "notifications/initialized":
            initialized = true
            await transport.log("Client initialized")
        case "notifications/cancelled":
            await transport.log("Request cancelled")
        default:
            await transport.log("Unknown notification: \(request.method)")
        }
    }

    private func handleInitialize(id: RequestID, params: [String: Any]?) -> JSONRPCResponse {
        let result: [String: Any] = [
            "protocolVersion": protocolVersion,
            "capabilities": [
                "tools": [:] as [String: Any]
            ],
            "serverInfo": serverInfo
        ]
        return .success(id: id, result: result)
    }

    private func handleToolsList(id: RequestID) -> JSONRPCResponse {
        // Placeholder - will be filled in Task 6
        let tools: [[String: Any]] = []
        return .success(id: id, result: ["tools": tools])
    }

    private func handleToolsCall(id: RequestID, params: [String: Any]?) async -> JSONRPCResponse {
        guard let params = params,
              let toolName = params["name"] as? String else {
            return .error(id: id, code: -32602, message: "Invalid params: missing tool name")
        }

        // Placeholder - will dispatch to tool handlers
        return .error(id: id, code: -32601, message: "Tool not found: \(toolName)")
    }
}
