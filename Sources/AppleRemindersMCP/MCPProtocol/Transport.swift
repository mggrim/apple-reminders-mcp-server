import Foundation

actor StdioTransport {
    private let input = FileHandle.standardInput
    private let output = FileHandle.standardOutput
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init() {
        encoder.outputFormatting = [.sortedKeys]
    }

    func readMessage() async throws -> JSONRPCRequest? {
        guard let line = readLine() else {
            return nil
        }

        guard !line.isEmpty else {
            return try await readMessage()
        }

        guard let data = line.data(using: .utf8) else {
            throw TransportError.invalidEncoding
        }

        return try decoder.decode(JSONRPCRequest.self, from: data)
    }

    func writeMessage(_ response: JSONRPCResponse) throws {
        let data = try encoder.encode(response)
        guard var jsonString = String(data: data, encoding: .utf8) else {
            throw TransportError.invalidEncoding
        }
        jsonString += "\n"

        guard let outputData = jsonString.data(using: .utf8) else {
            throw TransportError.invalidEncoding
        }

        output.write(outputData)
    }

    func log(_ message: String) {
        fputs("[AppleRemindersMCP] \(message)\n", stderr)
    }
}

enum TransportError: Error {
    case invalidEncoding
    case connectionClosed
}
