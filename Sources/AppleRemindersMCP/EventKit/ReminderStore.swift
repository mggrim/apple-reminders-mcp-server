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
