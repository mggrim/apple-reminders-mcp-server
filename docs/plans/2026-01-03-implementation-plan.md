# Apple Reminders MCP Server - Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a pure Swift MCP server providing full CRUD access to Apple Reminders via EventKit with ~10-50ms response times.

**Architecture:** Single Swift executable implementing MCP JSON-RPC 2.0 protocol over stdio. Direct EventKit framework access for native performance. Async/await throughout for non-blocking operations.

**Tech Stack:** Swift 5.9+, EventKit framework, Foundation (JSONSerialization for JSON-RPC), no external dependencies.

---

## Task 1: Project Setup

**Files:**
- Create: `Package.swift`
- Create: `Sources/AppleRemindersMCP/main.swift`
- Create: `.gitignore`

**Step 1: Create Package.swift**

```swift
// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AppleRemindersMCP",
    platforms: [.macOS(.v13)],
    targets: [
        .executableTarget(
            name: "AppleRemindersMCP",
            path: "Sources/AppleRemindersMCP"
        )
    ]
)
```

**Step 2: Create minimal main.swift**

```swift
import Foundation

@main
struct AppleRemindersMCP {
    static func main() {
        fputs("Apple Reminders MCP Server starting...\n", stderr)
    }
}
```

**Step 3: Create .gitignore**

```
.DS_Store
/.build
/Packages
xcuserdata/
DerivedData/
.swiftpm/
```

**Step 4: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds with no errors

**Step 5: Commit**

```bash
git add Package.swift Sources/ .gitignore
git commit -m "feat: initialize Swift package structure"
```

---

## Task 2: JSON-RPC Message Types

**Files:**
- Create: `Sources/AppleRemindersMCP/MCPProtocol/JSONRPCMessage.swift`

**Step 1: Create JSON-RPC message types**

```swift
import Foundation

// MARK: - JSON-RPC Request
struct JSONRPCRequest: Decodable {
    let jsonrpc: String
    let id: RequestID?
    let method: String
    let params: [String: Any]?

    enum CodingKeys: String, CodingKey {
        case jsonrpc, id, method, params
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        jsonrpc = try container.decode(String.self, forKey: .jsonrpc)
        id = try container.decodeIfPresent(RequestID.self, forKey: .id)
        method = try container.decode(String.self, forKey: .method)

        if let paramsData = try? container.decodeIfPresent(AnyCodable.self, forKey: .params) {
            params = paramsData.value as? [String: Any]
        } else {
            params = nil
        }
    }
}

// MARK: - Request ID (can be string or int)
enum RequestID: Codable, Equatable {
    case string(String)
    case int(Int)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let intValue = try? container.decode(Int.self) {
            self = .int(intValue)
        } else if let stringValue = try? container.decode(String.self) {
            self = .string(stringValue)
        } else {
            throw DecodingError.typeMismatch(RequestID.self, DecodingError.Context(
                codingPath: decoder.codingPath,
                debugDescription: "Expected Int or String"
            ))
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .int(let value): try container.encode(value)
        }
    }
}

// MARK: - JSON-RPC Response
struct JSONRPCResponse: Encodable {
    let jsonrpc: String = "2.0"
    let id: RequestID?
    let result: AnyCodable?
    let error: JSONRPCError?

    static func success(id: RequestID?, result: Any) -> JSONRPCResponse {
        JSONRPCResponse(id: id, result: AnyCodable(result), error: nil)
    }

    static func error(id: RequestID?, code: Int, message: String, data: Any? = nil) -> JSONRPCResponse {
        JSONRPCResponse(id: id, result: nil, error: JSONRPCError(code: code, message: message, data: data.map { AnyCodable($0) }))
    }
}

struct JSONRPCError: Encodable {
    let code: Int
    let message: String
    let data: AnyCodable?
}

// MARK: - AnyCodable wrapper for dynamic JSON
struct AnyCodable: Codable {
    let value: Any

    init(_ value: Any) {
        self.value = value
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()

        if container.decodeNil() {
            value = NSNull()
        } else if let bool = try? container.decode(Bool.self) {
            value = bool
        } else if let int = try? container.decode(Int.self) {
            value = int
        } else if let double = try? container.decode(Double.self) {
            value = double
        } else if let string = try? container.decode(String.self) {
            value = string
        } else if let array = try? container.decode([AnyCodable].self) {
            value = array.map { $0.value }
        } else if let dict = try? container.decode([String: AnyCodable].self) {
            value = dict.mapValues { $0.value }
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported type")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()

        switch value {
        case is NSNull:
            try container.encodeNil()
        case let bool as Bool:
            try container.encode(bool)
        case let int as Int:
            try container.encode(int)
        case let double as Double:
            try container.encode(double)
        case let string as String:
            try container.encode(string)
        case let array as [Any]:
            try container.encode(array.map { AnyCodable($0) })
        case let dict as [String: Any]:
            try container.encode(dict.mapValues { AnyCodable($0) })
        default:
            throw EncodingError.invalidValue(value, EncodingError.Context(
                codingPath: encoder.codingPath,
                debugDescription: "Unsupported type: \(type(of: value))"
            ))
        }
    }
}
```

**Step 2: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add Sources/AppleRemindersMCP/MCPProtocol/
git commit -m "feat: add JSON-RPC message types"
```

---

## Task 3: stdio Transport

**Files:**
- Create: `Sources/AppleRemindersMCP/MCPProtocol/Transport.swift`

**Step 1: Create stdio transport**

```swift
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
```

**Step 2: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add Sources/AppleRemindersMCP/MCPProtocol/Transport.swift
git commit -m "feat: add stdio transport layer"
```

---

## Task 4: MCP Server Core

**Files:**
- Create: `Sources/AppleRemindersMCP/MCPProtocol/MCPServer.swift`
- Modify: `Sources/AppleRemindersMCP/main.swift`

**Step 1: Create MCP server with initialize/shutdown**

```swift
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
                    try transport.writeMessage(response)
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

        let arguments = params["arguments"] as? [String: Any] ?? [:]

        // Placeholder - will dispatch to tool handlers
        return .error(id: id, code: -32601, message: "Tool not found: \(toolName)")
    }
}
```

**Step 2: Update main.swift**

```swift
import Foundation

@main
struct AppleRemindersMCP {
    static func main() async {
        let transport = StdioTransport()
        let server = MCPServer(transport: transport)
        await server.run()
    }
}
```

**Step 3: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 4: Commit**

```bash
git add Sources/
git commit -m "feat: add MCP server core with initialize/shutdown"
```

---

## Task 5: EventKit Reminder Store

**Files:**
- Create: `Sources/AppleRemindersMCP/EventKit/ReminderStore.swift`
- Create: `Sources/AppleRemindersMCP/EventKit/Models.swift`

**Step 1: Create Codable reminder models**

```swift
import Foundation
import EventKit

// MARK: - Reminder List
struct ReminderList: Codable {
    let id: String
    let name: String
    let color: String?

    init(from calendar: EKCalendar) {
        self.id = calendar.calendarIdentifier
        self.name = calendar.title
        self.color = calendar.cgColor.map { color in
            let components = color.components ?? [0, 0, 0, 1]
            let r = Int((components[0] ) * 255)
            let g = Int((components[1] ) * 255)
            let b = Int((components[2] ) * 255)
            return String(format: "#%02X%02X%02X", r, g, b)
        }
    }
}

// MARK: - Recurrence
struct Recurrence: Codable {
    let frequency: String
    let interval: Int
    let daysOfWeek: [String]?
    let endDate: String?
    let occurrenceCount: Int?

    init?(from rule: EKRecurrenceRule?) {
        guard let rule = rule else { return nil }

        switch rule.frequency {
        case .daily: frequency = "daily"
        case .weekly: frequency = "weekly"
        case .monthly: frequency = "monthly"
        case .yearly: frequency = "yearly"
        @unknown default: frequency = "unknown"
        }

        interval = rule.interval

        daysOfWeek = rule.daysOfTheWeek?.map { day in
            switch day.dayOfTheWeek {
            case .sunday: return "sunday"
            case .monday: return "monday"
            case .tuesday: return "tuesday"
            case .wednesday: return "wednesday"
            case .thursday: return "thursday"
            case .friday: return "friday"
            case .saturday: return "saturday"
            @unknown default: return "unknown"
            }
        }

        if let end = rule.recurrenceEnd {
            if let endDateValue = end.endDate {
                let formatter = ISO8601DateFormatter()
                endDate = formatter.string(from: endDateValue)
                occurrenceCount = nil
            } else {
                endDate = nil
                occurrenceCount = end.occurrenceCount
            }
        } else {
            endDate = nil
            occurrenceCount = nil
        }
    }
}

// MARK: - Location
struct ReminderLocation: Codable {
    let name: String?
    let latitude: Double?
    let longitude: Double?
    let radius: Double?
    let trigger: String?

    init?(from alarm: EKAlarm?) {
        guard let alarm = alarm,
              let location = alarm.structuredLocation else {
            return nil
        }

        name = location.title
        latitude = location.geoLocation?.coordinate.latitude
        longitude = location.geoLocation?.coordinate.longitude
        radius = location.radius

        switch alarm.proximity {
        case .enter: trigger = "enter"
        case .leave: trigger = "leave"
        case .none: trigger = nil
        @unknown default: trigger = nil
        }
    }
}

// MARK: - Subtask
struct Subtask: Codable {
    let id: String
    let title: String
    let isCompleted: Bool
}

// MARK: - Reminder
struct Reminder: Codable {
    let id: String
    let title: String
    let notes: String?
    let dueDate: String?
    let isCompleted: Bool
    let completedDate: String?
    let priority: Int
    let list: ReminderList
    let tags: [String]
    let recurrence: Recurrence?
    let location: ReminderLocation?
    let url: String?
    let createdDate: String?
    let modifiedDate: String?

    private static let isoFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    init(from reminder: EKReminder) {
        self.id = reminder.calendarItemIdentifier
        self.title = reminder.title ?? ""
        self.notes = reminder.notes

        if let dueDateComponents = reminder.dueDateComponents,
           let dueDate = Calendar.current.date(from: dueDateComponents) {
            self.dueDate = Self.isoFormatter.string(from: dueDate)
        } else {
            self.dueDate = nil
        }

        self.isCompleted = reminder.isCompleted

        if let completedDate = reminder.completionDate {
            self.completedDate = Self.isoFormatter.string(from: completedDate)
        } else {
            self.completedDate = nil
        }

        self.priority = reminder.priority
        self.list = ReminderList(from: reminder.calendar)

        // macOS 13+ supports tags via hasNotes workaround or direct if available
        #if swift(>=5.9)
        if #available(macOS 14.0, *) {
            // Note: EKReminder doesn't expose tags directly in EventKit
            // Tags are stored in notes or via CalendarItemExternalIdentifier patterns
            self.tags = []
        } else {
            self.tags = []
        }
        #else
        self.tags = []
        #endif

        self.recurrence = reminder.recurrenceRules?.first.flatMap { Recurrence(from: $0) }

        // Find location-based alarm
        self.location = reminder.alarms?.compactMap { ReminderLocation(from: $0) }.first

        self.url = reminder.url?.absoluteString

        if let createdDate = reminder.creationDate {
            self.createdDate = Self.isoFormatter.string(from: createdDate)
        } else {
            self.createdDate = nil
        }

        if let modifiedDate = reminder.lastModifiedDate {
            self.modifiedDate = Self.isoFormatter.string(from: modifiedDate)
        } else {
            self.modifiedDate = nil
        }
    }
}
```

**Step 2: Create ReminderStore actor**

```swift
import Foundation
import EventKit

actor ReminderStore {
    private let eventStore = EKEventStore()
    private var authorized = false

    enum ReminderStoreError: Error, LocalizedError {
        case notAuthorized
        case reminderNotFound(String)
        case listNotFound(String)
        case saveFailed(String)
        case deleteFailed(String)

        var errorDescription: String? {
            switch self {
            case .notAuthorized:
                return "Reminders access not granted. Enable in System Settings > Privacy & Security > Reminders."
            case .reminderNotFound(let id):
                return "Reminder not found: \(id)"
            case .listNotFound(let id):
                return "Reminder list not found: \(id)"
            case .saveFailed(let message):
                return "Failed to save reminder: \(message)"
            case .deleteFailed(let message):
                return "Failed to delete reminder: \(message)"
            }
        }
    }

    func requestAccess() async throws {
        if #available(macOS 14.0, *) {
            authorized = try await eventStore.requestFullAccessToReminders()
        } else {
            authorized = try await eventStore.requestAccess(to: .reminder)
        }

        if !authorized {
            throw ReminderStoreError.notAuthorized
        }
    }

    func ensureAuthorized() async throws {
        if !authorized {
            try await requestAccess()
        }
    }

    // MARK: - List Operations

    func getLists() async throws -> [ReminderList] {
        try await ensureAuthorized()
        let calendars = eventStore.calendars(for: .reminder)
        return calendars.map { ReminderList(from: $0) }
    }

    func createList(name: String) async throws -> ReminderList {
        try await ensureAuthorized()

        let calendar = EKCalendar(for: .reminder, eventStore: eventStore)
        calendar.title = name
        calendar.source = eventStore.defaultCalendarForNewReminders()?.source
            ?? eventStore.sources.first { $0.sourceType == .local }

        try eventStore.saveCalendar(calendar, commit: true)
        return ReminderList(from: calendar)
    }

    // MARK: - Reminder Operations

    func getReminder(id: String) async throws -> Reminder {
        try await ensureAuthorized()

        guard let item = eventStore.calendarItem(withIdentifier: id) as? EKReminder else {
            throw ReminderStoreError.reminderNotFound(id)
        }

        return Reminder(from: item)
    }

    func getReminders(
        listId: String? = nil,
        isCompleted: Bool? = nil,
        dueBefore: Date? = nil,
        dueAfter: Date? = nil
    ) async throws -> [Reminder] {
        try await ensureAuthorized()

        let calendars: [EKCalendar]
        if let listId = listId {
            guard let calendar = eventStore.calendar(withIdentifier: listId) else {
                throw ReminderStoreError.listNotFound(listId)
            }
            calendars = [calendar]
        } else {
            calendars = eventStore.calendars(for: .reminder)
        }

        let predicate = eventStore.predicateForReminders(in: calendars)

        let reminders = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<[EKReminder], Error>) in
            eventStore.fetchReminders(matching: predicate) { reminders in
                continuation.resume(returning: reminders ?? [])
            }
        }

        var filtered = reminders

        if let isCompleted = isCompleted {
            filtered = filtered.filter { $0.isCompleted == isCompleted }
        }

        if let dueBefore = dueBefore {
            filtered = filtered.filter { reminder in
                guard let components = reminder.dueDateComponents,
                      let dueDate = Calendar.current.date(from: components) else {
                    return false
                }
                return dueDate < dueBefore
            }
        }

        if let dueAfter = dueAfter {
            filtered = filtered.filter { reminder in
                guard let components = reminder.dueDateComponents,
                      let dueDate = Calendar.current.date(from: components) else {
                    return false
                }
                return dueDate > dueAfter
            }
        }

        return filtered.map { Reminder(from: $0) }
    }

    func createReminder(
        title: String,
        notes: String? = nil,
        listId: String? = nil,
        dueDate: Date? = nil,
        priority: Int = 0,
        url: String? = nil
    ) async throws -> Reminder {
        try await ensureAuthorized()

        let reminder = EKReminder(eventStore: eventStore)
        reminder.title = title
        reminder.notes = notes
        reminder.priority = priority

        if let listId = listId {
            guard let calendar = eventStore.calendar(withIdentifier: listId) else {
                throw ReminderStoreError.listNotFound(listId)
            }
            reminder.calendar = calendar
        } else {
            reminder.calendar = eventStore.defaultCalendarForNewReminders()
        }

        if let dueDate = dueDate {
            reminder.dueDateComponents = Calendar.current.dateComponents(
                [.year, .month, .day, .hour, .minute],
                from: dueDate
            )
        }

        if let urlString = url, let url = URL(string: urlString) {
            reminder.url = url
        }

        do {
            try eventStore.save(reminder, commit: true)
        } catch {
            throw ReminderStoreError.saveFailed(error.localizedDescription)
        }

        return Reminder(from: reminder)
    }

    func updateReminder(
        id: String,
        title: String? = nil,
        notes: String? = nil,
        dueDate: Date? = nil,
        priority: Int? = nil,
        isCompleted: Bool? = nil
    ) async throws -> Reminder {
        try await ensureAuthorized()

        guard let reminder = eventStore.calendarItem(withIdentifier: id) as? EKReminder else {
            throw ReminderStoreError.reminderNotFound(id)
        }

        if let title = title { reminder.title = title }
        if let notes = notes { reminder.notes = notes }
        if let priority = priority { reminder.priority = priority }
        if let isCompleted = isCompleted { reminder.isCompleted = isCompleted }

        if let dueDate = dueDate {
            reminder.dueDateComponents = Calendar.current.dateComponents(
                [.year, .month, .day, .hour, .minute],
                from: dueDate
            )
        }

        do {
            try eventStore.save(reminder, commit: true)
        } catch {
            throw ReminderStoreError.saveFailed(error.localizedDescription)
        }

        return Reminder(from: reminder)
    }

    func completeReminder(id: String, isCompleted: Bool) async throws -> Reminder {
        return try await updateReminder(id: id, isCompleted: isCompleted)
    }

    func deleteReminder(id: String) async throws {
        try await ensureAuthorized()

        guard let reminder = eventStore.calendarItem(withIdentifier: id) as? EKReminder else {
            throw ReminderStoreError.reminderNotFound(id)
        }

        do {
            try eventStore.remove(reminder, commit: true)
        } catch {
            throw ReminderStoreError.deleteFailed(error.localizedDescription)
        }
    }

    // MARK: - Query Operations

    func searchReminders(query: String) async throws -> [Reminder] {
        try await ensureAuthorized()

        let calendars = eventStore.calendars(for: .reminder)
        let predicate = eventStore.predicateForReminders(in: calendars)

        let reminders = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<[EKReminder], Error>) in
            eventStore.fetchReminders(matching: predicate) { reminders in
                continuation.resume(returning: reminders ?? [])
            }
        }

        let lowercaseQuery = query.lowercased()
        let filtered = reminders.filter { reminder in
            let titleMatch = reminder.title?.lowercased().contains(lowercaseQuery) ?? false
            let notesMatch = reminder.notes?.lowercased().contains(lowercaseQuery) ?? false
            return titleMatch || notesMatch
        }

        return filtered.map { Reminder(from: $0) }
    }

    func getUpcomingReminders(days: Int) async throws -> [Reminder] {
        let now = Date()
        let future = Calendar.current.date(byAdding: .day, value: days, to: now) ?? now
        return try await getReminders(isCompleted: false, dueBefore: future, dueAfter: now)
    }

    func getOverdueReminders() async throws -> [Reminder] {
        let now = Date()
        return try await getReminders(isCompleted: false, dueBefore: now)
    }
}
```

**Step 3: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 4: Commit**

```bash
git add Sources/AppleRemindersMCP/EventKit/
git commit -m "feat: add EventKit reminder store with CRUD operations"
```

---

## Task 6: Tool Registry

**Files:**
- Create: `Sources/AppleRemindersMCP/Tools/ToolRegistry.swift`

**Step 1: Create tool definitions**

```swift
import Foundation

struct ToolDefinition {
    let name: String
    let description: String
    let inputSchema: [String: Any]
}

struct ToolRegistry {
    static let tools: [ToolDefinition] = [
        // MARK: - Reminder CRUD
        ToolDefinition(
            name: "create_reminder",
            description: "Create a new reminder with optional properties",
            inputSchema: [
                "type": "object",
                "properties": [
                    "title": ["type": "string", "description": "The reminder title"],
                    "notes": ["type": "string", "description": "Additional notes"],
                    "listId": ["type": "string", "description": "ID of the list to add to"],
                    "dueDate": ["type": "string", "description": "ISO 8601 due date"],
                    "priority": ["type": "integer", "description": "1=high, 5=medium, 9=low, 0=none"],
                    "url": ["type": "string", "description": "Associated URL"]
                ],
                "required": ["title"]
            ]
        ),
        ToolDefinition(
            name: "get_reminder",
            description: "Get a specific reminder by ID",
            inputSchema: [
                "type": "object",
                "properties": [
                    "id": ["type": "string", "description": "The reminder ID"]
                ],
                "required": ["id"]
            ]
        ),
        ToolDefinition(
            name: "update_reminder",
            description: "Update an existing reminder",
            inputSchema: [
                "type": "object",
                "properties": [
                    "id": ["type": "string", "description": "The reminder ID"],
                    "title": ["type": "string", "description": "New title"],
                    "notes": ["type": "string", "description": "New notes"],
                    "dueDate": ["type": "string", "description": "New ISO 8601 due date"],
                    "priority": ["type": "integer", "description": "New priority"]
                ],
                "required": ["id"]
            ]
        ),
        ToolDefinition(
            name: "delete_reminder",
            description: "Delete a reminder",
            inputSchema: [
                "type": "object",
                "properties": [
                    "id": ["type": "string", "description": "The reminder ID"]
                ],
                "required": ["id"]
            ]
        ),
        ToolDefinition(
            name: "complete_reminder",
            description: "Mark a reminder as complete or incomplete",
            inputSchema: [
                "type": "object",
                "properties": [
                    "id": ["type": "string", "description": "The reminder ID"],
                    "isCompleted": ["type": "boolean", "description": "Completion status"]
                ],
                "required": ["id", "isCompleted"]
            ]
        ),

        // MARK: - List Management
        ToolDefinition(
            name: "list_reminder_lists",
            description: "Get all reminder lists",
            inputSchema: [
                "type": "object",
                "properties": [:] as [String: Any]
            ]
        ),
        ToolDefinition(
            name: "create_reminder_list",
            description: "Create a new reminder list",
            inputSchema: [
                "type": "object",
                "properties": [
                    "name": ["type": "string", "description": "The list name"]
                ],
                "required": ["name"]
            ]
        ),
        ToolDefinition(
            name: "get_reminders",
            description: "Get reminders with optional filters",
            inputSchema: [
                "type": "object",
                "properties": [
                    "listId": ["type": "string", "description": "Filter by list ID"],
                    "isCompleted": ["type": "boolean", "description": "Filter by completion status"],
                    "dueBefore": ["type": "string", "description": "ISO 8601 date upper bound"],
                    "dueAfter": ["type": "string", "description": "ISO 8601 date lower bound"]
                ]
            ]
        ),

        // MARK: - Search & Query
        ToolDefinition(
            name: "search_reminders",
            description: "Search reminders by text in title or notes",
            inputSchema: [
                "type": "object",
                "properties": [
                    "query": ["type": "string", "description": "Search query"]
                ],
                "required": ["query"]
            ]
        ),
        ToolDefinition(
            name: "get_upcoming_reminders",
            description: "Get reminders due within N days",
            inputSchema: [
                "type": "object",
                "properties": [
                    "days": ["type": "integer", "description": "Number of days to look ahead"]
                ],
                "required": ["days"]
            ]
        ),
        ToolDefinition(
            name: "get_overdue_reminders",
            description: "Get past-due incomplete reminders",
            inputSchema: [
                "type": "object",
                "properties": [:] as [String: Any]
            ]
        ),

        // MARK: - Integration
        ToolDefinition(
            name: "export_reminder_as_json",
            description: "Export a reminder as portable JSON for integration with other tools",
            inputSchema: [
                "type": "object",
                "properties": [
                    "id": ["type": "string", "description": "The reminder ID"]
                ],
                "required": ["id"]
            ]
        ),
        ToolDefinition(
            name: "import_reminder_from_json",
            description: "Create a reminder from external JSON data",
            inputSchema: [
                "type": "object",
                "properties": [
                    "title": ["type": "string", "description": "The reminder title"],
                    "notes": ["type": "string", "description": "Additional notes"],
                    "listId": ["type": "string", "description": "Target list ID"],
                    "dueDate": ["type": "string", "description": "ISO 8601 due date"],
                    "priority": ["type": "integer", "description": "Priority level"],
                    "url": ["type": "string", "description": "Source URL"],
                    "externalId": ["type": "string", "description": "External system ID (stored in notes)"]
                ],
                "required": ["title"]
            ]
        )
    ]

    static func toMCPFormat() -> [[String: Any]] {
        return tools.map { tool in
            [
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.inputSchema
            ]
        }
    }
}
```

**Step 2: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add Sources/AppleRemindersMCP/Tools/ToolRegistry.swift
git commit -m "feat: add tool registry with all 14 tool definitions"
```

---

## Task 7: Tool Handlers

**Files:**
- Create: `Sources/AppleRemindersMCP/Tools/ToolHandler.swift`
- Modify: `Sources/AppleRemindersMCP/MCPProtocol/MCPServer.swift`

**Step 1: Create tool handler**

```swift
import Foundation

actor ToolHandler {
    private let store: ReminderStore
    private let encoder = JSONEncoder()

    init(store: ReminderStore) {
        self.store = store
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
    }

    func handle(tool: String, arguments: [String: Any]) async -> ToolResult {
        do {
            switch tool {
            // MARK: - Reminder CRUD
            case "create_reminder":
                return try await handleCreateReminder(arguments)
            case "get_reminder":
                return try await handleGetReminder(arguments)
            case "update_reminder":
                return try await handleUpdateReminder(arguments)
            case "delete_reminder":
                return try await handleDeleteReminder(arguments)
            case "complete_reminder":
                return try await handleCompleteReminder(arguments)

            // MARK: - List Management
            case "list_reminder_lists":
                return try await handleListReminderLists()
            case "create_reminder_list":
                return try await handleCreateReminderList(arguments)
            case "get_reminders":
                return try await handleGetReminders(arguments)

            // MARK: - Search & Query
            case "search_reminders":
                return try await handleSearchReminders(arguments)
            case "get_upcoming_reminders":
                return try await handleGetUpcomingReminders(arguments)
            case "get_overdue_reminders":
                return try await handleGetOverdueReminders()

            // MARK: - Integration
            case "export_reminder_as_json":
                return try await handleExportReminder(arguments)
            case "import_reminder_from_json":
                return try await handleImportReminder(arguments)

            default:
                return .error("Unknown tool: \(tool)")
            }
        } catch {
            return .error(error.localizedDescription)
        }
    }

    // MARK: - Reminder CRUD Handlers

    private func handleCreateReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let title = args["title"] as? String else {
            return .error("Missing required parameter: title")
        }

        let dueDate = (args["dueDate"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }

        let reminder = try await store.createReminder(
            title: title,
            notes: args["notes"] as? String,
            listId: args["listId"] as? String,
            dueDate: dueDate,
            priority: args["priority"] as? Int ?? 0,
            url: args["url"] as? String
        )

        return .success(encode(reminder))
    }

    private func handleGetReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let id = args["id"] as? String else {
            return .error("Missing required parameter: id")
        }

        let reminder = try await store.getReminder(id: id)
        return .success(encode(reminder))
    }

    private func handleUpdateReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let id = args["id"] as? String else {
            return .error("Missing required parameter: id")
        }

        let dueDate = (args["dueDate"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }

        let reminder = try await store.updateReminder(
            id: id,
            title: args["title"] as? String,
            notes: args["notes"] as? String,
            dueDate: dueDate,
            priority: args["priority"] as? Int,
            isCompleted: args["isCompleted"] as? Bool
        )

        return .success(encode(reminder))
    }

    private func handleDeleteReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let id = args["id"] as? String else {
            return .error("Missing required parameter: id")
        }

        try await store.deleteReminder(id: id)
        return .success("Reminder deleted successfully")
    }

    private func handleCompleteReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let id = args["id"] as? String,
              let isCompleted = args["isCompleted"] as? Bool else {
            return .error("Missing required parameters: id, isCompleted")
        }

        let reminder = try await store.completeReminder(id: id, isCompleted: isCompleted)
        return .success(encode(reminder))
    }

    // MARK: - List Management Handlers

    private func handleListReminderLists() async throws -> ToolResult {
        let lists = try await store.getLists()
        return .success(encode(lists))
    }

    private func handleCreateReminderList(_ args: [String: Any]) async throws -> ToolResult {
        guard let name = args["name"] as? String else {
            return .error("Missing required parameter: name")
        }

        let list = try await store.createList(name: name)
        return .success(encode(list))
    }

    private func handleGetReminders(_ args: [String: Any]) async throws -> ToolResult {
        let dueBefore = (args["dueBefore"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }
        let dueAfter = (args["dueAfter"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }

        let reminders = try await store.getReminders(
            listId: args["listId"] as? String,
            isCompleted: args["isCompleted"] as? Bool,
            dueBefore: dueBefore,
            dueAfter: dueAfter
        )

        return .success(encode(reminders))
    }

    // MARK: - Search & Query Handlers

    private func handleSearchReminders(_ args: [String: Any]) async throws -> ToolResult {
        guard let query = args["query"] as? String else {
            return .error("Missing required parameter: query")
        }

        let reminders = try await store.searchReminders(query: query)
        return .success(encode(reminders))
    }

    private func handleGetUpcomingReminders(_ args: [String: Any]) async throws -> ToolResult {
        guard let days = args["days"] as? Int else {
            return .error("Missing required parameter: days")
        }

        let reminders = try await store.getUpcomingReminders(days: days)
        return .success(encode(reminders))
    }

    private func handleGetOverdueReminders() async throws -> ToolResult {
        let reminders = try await store.getOverdueReminders()
        return .success(encode(reminders))
    }

    // MARK: - Integration Handlers

    private func handleExportReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let id = args["id"] as? String else {
            return .error("Missing required parameter: id")
        }

        let reminder = try await store.getReminder(id: id)
        return .success(encode(reminder))
    }

    private func handleImportReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let title = args["title"] as? String else {
            return .error("Missing required parameter: title")
        }

        var notes = args["notes"] as? String ?? ""
        if let externalId = args["externalId"] as? String {
            notes = notes.isEmpty ? "[External: \(externalId)]" : "\(notes)\n\n[External: \(externalId)]"
        }

        let dueDate = (args["dueDate"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }

        let reminder = try await store.createReminder(
            title: title,
            notes: notes.isEmpty ? nil : notes,
            listId: args["listId"] as? String,
            dueDate: dueDate,
            priority: args["priority"] as? Int ?? 0,
            url: args["url"] as? String
        )

        return .success(encode(reminder))
    }

    // MARK: - Helpers

    private func encode<T: Encodable>(_ value: T) -> String {
        guard let data = try? encoder.encode(value),
              let string = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return string
    }
}

enum ToolResult {
    case success(String)
    case error(String)

    var content: [[String: Any]] {
        switch self {
        case .success(let text):
            return [["type": "text", "text": text]]
        case .error(let message):
            return [["type": "text", "text": "Error: \(message)"]]
        }
    }

    var isError: Bool {
        if case .error = self { return true }
        return false
    }
}
```

**Step 2: Update MCPServer to use tool handler**

Replace `Sources/AppleRemindersMCP/MCPProtocol/MCPServer.swift`:

```swift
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
                    try transport.writeMessage(response)
                }
            } catch {
                await transport.log("Error: \(error)")
                break
            }
        }
    }

    private func handleRequest(_ request: JSONRPCRequest) async -> JSONRPCResponse? {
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
```

**Step 3: Update main.swift**

```swift
import Foundation

@main
struct AppleRemindersMCP {
    static func main() async {
        let transport = StdioTransport()
        let store = ReminderStore()
        let server = MCPServer(transport: transport, store: store)
        await server.run()
    }
}
```

**Step 4: Verify build**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build`
Expected: Build succeeds

**Step 5: Commit**

```bash
git add Sources/
git commit -m "feat: add tool handlers and wire up to MCP server"
```

---

## Task 8: Build Release & Configure Claude Desktop

**Files:**
- Modify: `~/Library/Application Support/Claude/claude_desktop_config.json`

**Step 1: Build release binary**

Run: `cd ~/Documents/apple-reminders-mcp-server && swift build -c release`
Expected: Build succeeds, binary at `.build/release/AppleRemindersMCP`

**Step 2: Test binary runs**

Run: `echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | ~/Documents/apple-reminders-mcp-server/.build/release/AppleRemindersMCP 2>/dev/null | head -1`
Expected: JSON response with protocolVersion

**Step 3: Add to Claude Desktop config**

Add to mcpServers in `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
"apple-reminders": {
  "command": "/Users/matthewgrimes/Documents/apple-reminders-mcp-server/.build/release/AppleRemindersMCP"
}
```

**Step 4: Restart Claude Desktop**

Quit and reopen Claude Desktop app.

**Step 5: Test in Claude Desktop**

Ask Claude: "List my reminder lists"
Expected: Returns list of your Apple Reminders lists

**Step 6: Commit**

```bash
git add -A
git commit -m "chore: release build and configuration"
```

---

## Task 9: Integration Testing

**Step 1: Test create reminder**

In Claude Desktop, ask: "Create a reminder called 'Test from Claude' due tomorrow"
Expected: Reminder appears in Apple Reminders app

**Step 2: Test complete reminder**

Ask Claude: "Complete the 'Test from Claude' reminder"
Expected: Reminder marked complete

**Step 3: Test delete reminder**

Ask Claude: "Delete the 'Test from Claude' reminder"
Expected: Reminder removed

**Step 4: Test Trello integration flow**

Ask Claude: "Export my most recent reminder as JSON, then describe what fields would map to a Trello card"
Expected: JSON output with mapping explanation

---

## Summary

| Task | Description | Files |
|------|-------------|-------|
| 1 | Project setup | Package.swift, main.swift, .gitignore |
| 2 | JSON-RPC messages | JSONRPCMessage.swift |
| 3 | stdio transport | Transport.swift |
| 4 | MCP server core | MCPServer.swift, main.swift |
| 5 | EventKit store | ReminderStore.swift, Models.swift |
| 6 | Tool registry | ToolRegistry.swift |
| 7 | Tool handlers | ToolHandler.swift, MCPServer.swift |
| 8 | Build & config | claude_desktop_config.json |
| 9 | Integration tests | Manual testing |

Total: ~650 lines of Swift code, 14 tools, native EventKit performance.
