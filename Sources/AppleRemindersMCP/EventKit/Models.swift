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
