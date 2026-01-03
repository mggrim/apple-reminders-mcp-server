# Apple Reminders MCP Server - Design

## Overview

Pure Swift MCP server providing full CRUD access to Apple Reminders via EventKit framework. Designed for maximum responsiveness (~10-50ms) and integration with other MCP servers (Trello).

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                  Claude Desktop                      │
└──────────────────────┬──────────────────────────────┘
                       │ stdio (JSON-RPC)
┌──────────────────────▼──────────────────────────────┐
│           Swift MCP Server (single binary)          │
├─────────────────────────────────────────────────────┤
│  MCP Protocol Layer    │    Tool Handlers           │
│  - JSON-RPC parsing    │    - CRUD operations       │
│  - stdio transport     │    - List management       │
│  - Request routing     │    - Search/filter         │
├────────────────────────┴────────────────────────────┤
│                   EventKit Framework                 │
│            (Native Apple Reminders API)             │
└─────────────────────────────────────────────────────┘
```

**Key decisions:**
- Single Swift executable, no external dependencies
- Direct EventKit access for ~10-50ms response times
- MCP protocol implemented natively (JSON-RPC over stdio)
- Async/await for non-blocking operations

## MCP Tools

### Reminder CRUD

| Tool | Description |
|------|-------------|
| `create_reminder` | Create with full properties (title, due date, notes, priority, list, tags, recurrence, location, URL) |
| `get_reminder` | Fetch single reminder by ID |
| `update_reminder` | Modify any properties |
| `delete_reminder` | Remove a reminder |
| `complete_reminder` | Mark complete/incomplete |

### List Management

| Tool | Description |
|------|-------------|
| `list_reminder_lists` | Get all reminder lists |
| `create_reminder_list` | Create a new list |
| `get_reminders` | Fetch reminders with filters (list, date range, completed status, tags, priority) |

### Search & Query

| Tool | Description |
|------|-------------|
| `search_reminders` | Full-text search across title/notes |
| `get_upcoming_reminders` | Reminders due within N days |
| `get_overdue_reminders` | Past-due incomplete reminders |

### Integration

| Tool | Description |
|------|-------------|
| `export_reminder_as_json` | Get reminder in portable format for passing to other MCP servers |
| `import_reminder_from_json` | Create reminder from external data (e.g., Trello card) |

## Data Models

### Reminder Object

```json
{
  "id": "x-apple-reminder://...",
  "title": "Review PR",
  "notes": "Check the auth refactor",
  "dueDate": "2026-01-04T10:00:00Z",
  "isCompleted": false,
  "completedDate": null,
  "priority": 1,
  "list": {
    "id": "...",
    "name": "Work"
  },
  "tags": ["code-review", "urgent"],
  "recurrence": {
    "frequency": "weekly",
    "interval": 1,
    "daysOfWeek": ["monday", "wednesday"]
  },
  "location": {
    "name": "Office",
    "latitude": 37.7749,
    "longitude": -122.4194,
    "radius": 100,
    "trigger": "enter"
  },
  "url": "https://github.com/org/repo/pull/123",
  "subtasks": [
    {"id": "...", "title": "Check tests", "isCompleted": true},
    {"id": "...", "title": "Review security", "isCompleted": false}
  ],
  "createdDate": "2026-01-03T08:00:00Z",
  "modifiedDate": "2026-01-03T09:30:00Z"
}
```

**Priority mapping:** 1 = high, 5 = medium, 9 = low (matches Apple's internal values)

**Null handling:** Optional fields return `null` when not set rather than being omitted.

## Project Structure

```
apple-reminders-mcp-server/
├── Package.swift              # Swift Package Manager manifest
├── Sources/
│   └── AppleRemindersMCP/
│       ├── main.swift         # Entry point, stdio loop
│       ├── MCPProtocol/
│       │   ├── Transport.swift      # stdio read/write
│       │   ├── JSONRPCMessage.swift # Request/response types
│       │   └── MCPServer.swift      # Protocol handler
│       ├── Tools/
│       │   ├── ToolRegistry.swift   # Tool definitions & routing
│       │   ├── ReminderTools.swift  # CRUD operations
│       │   ├── ListTools.swift      # List management
│       │   ├── QueryTools.swift     # Search & filters
│       │   └── IntegrationTools.swift # JSON export/import
│       └── EventKit/
│           ├── ReminderStore.swift  # EventKit wrapper
│           └── Models.swift         # Codable structs
├── README.md
└── .gitignore
```

**Build output:** Single binary at `.build/release/AppleRemindersMCP`

## Claude Desktop Configuration

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
"apple-reminders": {
  "command": "/Users/matthewgrimes/Documents/apple-reminders-mcp-server/.build/release/AppleRemindersMCP"
}
```

## Permissions & Security

**macOS permissions required:**
- Reminders access via EventKit (prompted on first run)
- Granted per-app in System Settings > Privacy & Security > Reminders

**First-run behavior:**
1. Server starts, requests EventKit access
2. macOS shows permission dialog
3. User grants access once, persists across restarts

**Error handling:**
- Permission denied: tools return clear error with instructions
- EventKit handles Reminders.app sync state transparently

**Security:**
- No API keys or tokens needed (uses system keychain implicitly)
- Reminder IDs are opaque Apple URLs, not guessable
