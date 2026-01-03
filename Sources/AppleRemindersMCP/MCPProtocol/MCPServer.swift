import Foundation

actor MCPServer {
    private let transport: StdioTransport
    private let toolHandler: ToolHandler
    private var initialized = false
    private let protocolVersion = "2025-11-25"
    private let serverInfo = ["name": "apple-reminders-mcp", "version": "1.0.0"]

    init(transport: StdioTransport, store: ReminderStore) {
        self.transport = transport
        self.toolHandler = ToolHandler(store: store)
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
        let tools = ToolRegistry.toMCPFormat()
        return .success(id: id, result: ["tools": tools])
    }

    private func handleToolsCall(id: RequestID, params: [String: Any]?) async -> JSONRPCResponse {
        guard let params = params,
              let toolName = params["name"] as? String else {
            return .error(id: id, code: -32602, message: "Invalid params: missing tool name")
        }

        let arguments = params["arguments"] as? [String: Any] ?? [:]
        let result = await toolHandler.handle(tool: toolName, arguments: arguments)

        let response: [String: Any] = [
            "content": result.content,
            "isError": result.isError
        ]

        return .success(id: id, result: response)
    }
}
