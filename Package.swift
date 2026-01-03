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
