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
        ),

        // MARK: - Email Linking
        ToolDefinition(
            name: "link_email_to_reminder",
            description: "Link an Apple Mail email to a reminder by storing the email's message:// URL in the notes field. The URL becomes a clickable link in Reminders that opens the email.",
            inputSchema: [
                "type": "object",
                "properties": [
                    "reminderId": ["type": "string", "description": "The reminder ID to link the email to"],
                    "emailUrl": ["type": "string", "description": "The message:// URL of the email (from Apple Mail's Copy Link or message ID)"],
                    "emailSubject": ["type": "string", "description": "Optional email subject for display"]
                ],
                "required": ["reminderId", "emailUrl"]
            ]
        ),
        ToolDefinition(
            name: "get_linked_emails",
            description: "Extract any linked email URLs from a reminder's notes field",
            inputSchema: [
                "type": "object",
                "properties": [
                    "reminderId": ["type": "string", "description": "The reminder ID to check for linked emails"]
                ],
                "required": ["reminderId"]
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
