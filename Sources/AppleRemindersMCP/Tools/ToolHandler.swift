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

            // MARK: - Email Linking
            case "link_email_to_reminder":
                return try await handleLinkEmailToReminder(arguments)
            case "get_linked_emails":
                return try await handleGetLinkedEmails(arguments)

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

    // MARK: - Email Linking Handlers

    private func handleLinkEmailToReminder(_ args: [String: Any]) async throws -> ToolResult {
        guard let reminderId = args["reminderId"] as? String else {
            return .error("Missing required parameter: reminderId")
        }
        guard let emailUrl = args["emailUrl"] as? String else {
            return .error("Missing required parameter: emailUrl")
        }

        // Validate it's a message:// URL
        guard emailUrl.hasPrefix("message://") else {
            return .error("Invalid email URL: must start with message://")
        }

        // Get current reminder
        let reminder = try await store.getReminder(id: reminderId)

        // Build the email link text
        let emailSubject = args["emailSubject"] as? String
        let linkText: String
        if let subject = emailSubject {
            linkText = "📧 \(subject)\n\(emailUrl)"
        } else {
            linkText = "📧 Linked email: \(emailUrl)"
        }

        // Append to existing notes or create new
        let newNotes: String
        if let existingNotes = reminder.notes, !existingNotes.isEmpty {
            newNotes = "\(existingNotes)\n\n\(linkText)"
        } else {
            newNotes = linkText
        }

        // Update the reminder
        let updated = try await store.updateReminder(id: reminderId, notes: newNotes)
        return .success(encode(updated))
    }

    private func handleGetLinkedEmails(_ args: [String: Any]) async throws -> ToolResult {
        guard let reminderId = args["reminderId"] as? String else {
            return .error("Missing required parameter: reminderId")
        }

        let reminder = try await store.getReminder(id: reminderId)

        guard let notes = reminder.notes else {
            return .success("{\"emails\": []}")
        }

        // Extract all message:// URLs from notes
        let pattern = "message://[^\\s<>\"']+"
        let regex = try NSRegularExpression(pattern: pattern, options: [])
        let range = NSRange(notes.startIndex..., in: notes)
        let matches = regex.matches(in: notes, options: [], range: range)

        let urls = matches.compactMap { match -> String? in
            guard let range = Range(match.range, in: notes) else { return nil }
            return String(notes[range])
        }

        struct LinkedEmails: Codable {
            let emails: [String]
        }

        return .success(encode(LinkedEmails(emails: urls)))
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
