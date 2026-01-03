import Foundation

// Non-actor class to handle blocking stdio operations
final class StdioTransport: @unchecked Sendable {
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init() {
        encoder.outputFormatting = [.sortedKeys]
        // Disable output buffering
        setbuf(stdout, nil)
    }

    func readMessage() -> JSONRPCRequest? {
        guard let line = readLine() else {
            return nil
        }

        guard !line.isEmpty else {
            return readMessage()
        }

        guard let data = line.data(using: .utf8) else {
            log("Error: Invalid UTF-8 encoding in input")
            return readMessage()
        }

        do {
            return try decoder.decode(JSONRPCRequest.self, from: data)
        } catch {
            log("Error decoding JSON: \(error)")
            return readMessage()
        }
    }

    func writeMessage(_ response: JSONRPCResponse) {
        do {
            let data = try encoder.encode(response)
            guard let jsonString = String(data: data, encoding: .utf8) else {
                log("Error: Could not encode response to UTF-8")
                return
            }
            print(jsonString)
            fflush(stdout)
        } catch {
            log("Error encoding response: \(error)")
        }
    }

    func log(_ message: String) {
        fputs("[AppleRemindersMCP] \(message)\n", stderr)
        fflush(stderr)
    }
}

enum TransportError: Error {
    case invalidEncoding
    case connectionClosed
}
