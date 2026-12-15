import SwiftUI
import WidgetKit

// MARK: - Shared JSON Snapshot written live by YOU Electron Main Process

struct YouWidgetPalette: Codable {
    let paperBg: String
    let paperElevated: String
    let paperMuted: String
    let ink: String
    let inkSecondary: String
    let inkMuted: String
    let ruleHairline: String
    let ruleStrong: String
    let accent: String
    let coreBg: String
    let pillarBg: String
    let doneInk: String
    let doneBg: String
    let decayInk: String
    let heat0: String
    let heat1: String
    let heat2: String
    let heat3: String
    let heat4: String
    let isDark: Bool
}

struct YouWidgetCell: Codable, Identifiable {
    var id: Int { gridY * 9 + gridX }
    let gridX: Int
    let gridY: Int
    let type: String
    let text: String
    let bgHex: String
    let textHex: String
    let isFocus: Bool
    let doneToday: Bool
    let isDecaying: Bool
    let streak: Int
    let pillarName: String
}

struct YouWidgetHabit: Codable, Identifiable {
    let id: Int
    let text: String
    let pillarName: String
    let doneToday: Bool
    let streak: Int
    let isDecaying: Bool
}

struct YouWidgetReminder: Codable, Identifiable {
    let id: Int
    let title: String
    let timeHHMM: String
    let daysLabel: String
    let enabled: Bool
}

struct YouWidgetJournal: Codable {
    let date: String
    let win: String
    let bottleneck: String
    let tomorrowPriority: String
    let mood: String
}

struct YouWidgetSnapshot: Codable {
    let updatedAt: String
    let todayISO: String
    let chartTitle: String
    let chartYear: Int
    let themeName: String
    let palette: YouWidgetPalette
    let coreGoal: String
    let compassCells: [YouWidgetCell] // 9 cells (3x3 center block)
    let allCells: [YouWidgetCell]     // 81 cells (full 9x9)
    let focusedHabits: [YouWidgetHabit]
    let completedToday: Int
    let totalFocused: Int
    let totalStamps: Int
    let bestStreak: Int
    let blindSpots: Int
    let heatmapCounts: [Int]          // Last 70 days (10 weeks x 7 days)
    let reminders: [YouWidgetReminder]
    let journal: YouWidgetJournal?

    static var placeholder: YouWidgetSnapshot {
        let pal = YouWidgetPalette(
            paperBg: "#FBF8F1",
            paperElevated: "#FFFDF8",
            paperMuted: "#F3ECE0",
            ink: "#1F1B16",
            inkSecondary: "#4E463D",
            inkMuted: "#887E72",
            ruleHairline: "#DDD4C3",
            ruleStrong: "#4A4035",
            accent: "#B5382A",
            coreBg: "#FDF3EF",
            pillarBg: "#F5EFE3",
            doneInk: "#2F6B48",
            doneBg: "#E6F2EB",
            decayInk: "#B45309",
            heat0: "#ECE5D8",
            heat1: "#E8BFB4",
            heat2: "#DC8E7E",
            heat3: "#C85E4E",
            heat4: "#9E2D20",
            isDark: false
        )
        let compass = (0..<9).map { idx -> YouWidgetCell in
            let lx = idx % 3
            let ly = idx / 3
            let isCore = (lx == 1 && ly == 1)
            let labels = ["Health", "Study", "Focus", "Craft", "My Main Goal", "Mindset", "People", "Finance", "Habits"]
            return YouWidgetCell(
                gridX: 3 + lx,
                gridY: 3 + ly,
                type: isCore ? "core" : "pillar_center",
                text: labels[idx],
                bgHex: isCore ? pal.coreBg : pal.pillarBg,
                textHex: isCore ? pal.accent : pal.ink,
                isFocus: false,
                doneToday: false,
                isDecaying: false,
                streak: 0,
                pillarName: labels[idx]
            )
        }
        return YouWidgetSnapshot(
            updatedAt: "",
            todayISO: "Today",
            chartTitle: "My Harada Sheet",
            chartYear: 2026,
            themeName: "Washi Cream",
            palette: pal,
            coreGoal: "Arrange Your Life",
            compassCells: compass,
            allCells: [],
            focusedHabits: [
                YouWidgetHabit(id: 1, text: "Open YOU to pin your daily focus habits", pillarName: "Focus", doneToday: false, streak: 0, isDecaying: false),
            ],
            completedToday: 0,
            totalFocused: 1,
            totalStamps: 0,
            bestStreak: 0,
            blindSpots: 0,
            heatmapCounts: Array(repeating: 0, count: 70),
            reminders: [],
            journal: nil
        )
    }
}

// MARK: - Color Hex Helper

extension Color {
    init(hex: String, fallback: Color = .primary) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        guard cleaned.count == 6, Scanner(string: cleaned).scanHexInt64(&int) else {
            self = fallback
            return
        }
        let r = Double((int >> 16) & 0xFF) / 255.0
        let g = Double((int >> 8) & 0xFF) / 255.0
        let b = Double(int & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b)
    }
}

// MARK: - Data Loader (Reads live widget-state.json written by YOU Electron App)

enum YouSnapshotStore {
    static func load() -> YouWidgetSnapshot {
        var candidates: [URL] = []
        if let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            candidates.append(appSupport.appendingPathComponent("YOU/widget-state.json"))
        }
        let home = FileManager.default.homeDirectoryForCurrentUser
        candidates.append(home.appendingPathComponent("Library/Application Support/YOU/widget-state.json"))

        for url in candidates {
            if let data = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode(YouWidgetSnapshot.self, from: data) {
                return decoded
            }
        }
        return .placeholder
    }
}

// MARK: - Timeline Provider

struct YouEntry: TimelineEntry {
    let date: Date
    let snapshot: YouWidgetSnapshot
}

struct YouTimelineProvider: TimelineProvider {
    func placeholder(in context: Context) -> YouEntry {
        YouEntry(date: Date(), snapshot: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (YouEntry) -> Void) {
        completion(YouEntry(date: Date(), snapshot: YouSnapshotStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<YouEntry>) -> Void) {
        let entry = YouEntry(date: Date(), snapshot: YouSnapshotStore.load())
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }
}

// MARK: - Shared Paper Header

struct PaperWidgetHeader: View {
    let title: String
    let trailing: String
    let palette: YouWidgetPalette

    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(Color(hex: palette.accent))
                .frame(width: 6, height: 6)
            Text(title)
                .font(.system(size: 11, weight: .bold, design: .serif))
                .foregroundColor(Color(hex: palette.ink))
                .lineLimit(1)
            Spacer(minLength: 4)
            Text(trailing)
                .font(.system(size: 9, weight: .medium, design: .monospaced))
                .foregroundColor(Color(hex: palette.inkMuted))
                .lineLimit(1)
        }
    }
}

// MARK: - WIDGET 1: Goal Compass (3x3 Main Goal + 8 Pillars)

struct GoalCompassView: View {
    let snapshot: YouWidgetSnapshot
    @Environment(\.widgetFamily) var family

    var body: some View {
        let p = snapshot.palette
        VStack(alignment: .leading, spacing: 6) {
            PaperWidgetHeader(
                title: snapshot.chartTitle,
                trailing: "\(snapshot.chartYear)",
                palette: p
            )

            let cells = snapshot.compassCells.count == 9 ? snapshot.compassCells : YouWidgetSnapshot.placeholder.compassCells
            VStack(spacing: 1.5) {
                ForEach(0..<3, id: \.self) { row in
                    HStack(spacing: 1.5) {
                        ForEach(0..<3, id: \.self) { col in
                            let cell = cells[row * 3 + col]
                            let isCore = (row == 1 && col == 1)
                            ZStack {
                                Color(hex: cell.bgHex, fallback: Color(hex: isCore ? p.coreBg : p.pillarBg))
                                Text(cell.text.isEmpty ? (isCore ? "Goal" : "·") : cell.text)
                                    .font(.system(size: family == .systemSmall ? (isCore ? 8.5 : 7.5) : (isCore ? 11 : 10), weight: isCore ? .bold : .semibold, design: .serif))
                                    .foregroundColor(Color(hex: cell.textHex, fallback: Color(hex: p.ink)))
                                    .multilineTextAlignment(.center)
                                    .lineLimit(3)
                                    .padding(3)
                            }
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                    }
                }
            }
            .background(Color(hex: p.ruleHairline))
            .overlay(
                RoundedRectangle(cornerRadius: 3)
                    .stroke(Color(hex: p.ruleStrong), lineWidth: 1.2)
            )
            .clipShape(RoundedRectangle(cornerRadius: 3))
        }
        .padding(12)
        .widgetURL(URL(string: "youapp://open?tab=grid"))
        .containerBackground(Color(hex: p.paperBg), for: .widget)
    }
}

struct YUGoalCompassWidget: Widget {
    let kind = "org.youapp.harada.widget.goal-compass"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: YouTimelineProvider()) { entry in
            GoalCompassView(snapshot: entry.snapshot)
        }
        .configurationDisplayName("Goal Compass (3×3)")
        .description("Keep your central life goal and 8 Harada pillars right on your desktop.")
        .supportedFamilies([.systemSmall, .systemMedium])
        .contentMarginsDisabled()
    }
}

// MARK: - WIDGET 2: Today's Focus Tasks

struct TodayTasksView: View {
    let snapshot: YouWidgetSnapshot
    @Environment(\.widgetFamily) var family

    var body: some View {
        let p = snapshot.palette
        let maxItems = family == .systemSmall ? 3 : (family == .systemMedium ? 4 : 8)
        let pct = snapshot.totalFocused > 0 ? Double(snapshot.completedToday) / Double(snapshot.totalFocused) : 0.0

        VStack(alignment: .leading, spacing: 7) {
            PaperWidgetHeader(
                title: "Today’s Focus",
                trailing: "\(snapshot.completedToday)/\(snapshot.totalFocused)",
                palette: p
            )

            // Progress rule
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color(hex: p.paperMuted))
                    Capsule()
                        .fill(Color(hex: p.doneInk))
                        .frame(width: max(0, geo.size.width * pct))
                }
            }
            .frame(height: 4)

            if snapshot.focusedHabits.isEmpty {
                Spacer()
                Text("Pin 3–5 daily habits in YOU to track them here.")
                    .font(.system(size: 11, design: .serif))
                    .foregroundColor(Color(hex: p.inkMuted))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                Spacer()
            } else {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(snapshot.focusedHabits.prefix(maxItems)) { h in
                        HStack(spacing: 7) {
                            ZStack {
                                Circle()
                                    .stroke(Color(hex: h.doneToday ? p.doneInk : p.inkMuted), lineWidth: 1.3)
                                    .frame(width: 13, height: 13)
                                if h.doneToday {
                                    Circle()
                                        .fill(Color(hex: p.doneInk))
                                        .frame(width: 13, height: 13)
                                    Image(systemName: "checkmark")
                                        .font(.system(size: 7.5, weight: .bold))
                                        .foregroundColor(.white)
                                }
                            }
                            VStack(alignment: .leading, spacing: 1) {
                                Text(h.text)
                                    .font(.system(size: family == .systemSmall ? 10.5 : 11.5, weight: .medium))
                                    .foregroundColor(Color(hex: h.doneToday ? p.inkMuted : p.ink))
                                    .strikethrough(h.doneToday)
                                    .lineLimit(1)
                                if family != .systemSmall {
                                    Text(h.pillarName)
                                        .font(.system(size: 9))
                                        .foregroundColor(Color(hex: p.inkMuted))
                                        .lineLimit(1)
                                }
                            }
                            Spacer(minLength: 2)
                            if h.streak > 0 {
                                Text("\(h.streak)d")
                                    .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                    .foregroundColor(Color(hex: p.accent))
                            }
                        }
                        .padding(.horizontal, 6)
                        .padding(.vertical, 4)
                        .background(Color(hex: h.doneToday ? p.doneBg : p.paperElevated))
                        .overlay(
                            RoundedRectangle(cornerRadius: 5)
                                .stroke(Color(hex: h.doneToday ? p.doneInk : p.ruleHairline).opacity(0.6), lineWidth: 0.8)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .padding(12)
        .widgetURL(URL(string: "youapp://open?tab=today"))
        .containerBackground(Color(hex: p.paperBg), for: .widget)
    }
}

struct YUTodayTasksWidget: Widget {
    let kind = "org.youapp.harada.widget.today-tasks"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: YouTimelineProvider()) { entry in
            TodayTasksView(snapshot: entry.snapshot)
        }
        .configurationDisplayName("Today’s Focus Habits")
        .description("See your daily Harada focus tasks, progress bar, and live streaks.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

// MARK: - WIDGET 3: Mini 9x9 Harada Mandala Sheet

struct MiniMandalaView: View {
    let snapshot: YouWidgetSnapshot

    var body: some View {
        let p = snapshot.palette
        let lookup = Dictionary(uniqueKeysWithValues: snapshot.allCells.map { ("\($0.gridX),\($0.gridY)", $0) })

        VStack(alignment: .leading, spacing: 6) {
            PaperWidgetHeader(
                title: snapshot.chartTitle,
                trailing: "9×9 SHEET",
                palette: p
            )

            VStack(spacing: 1.5) {
                ForEach(0..<3, id: \.self) { by in
                    HStack(spacing: 1.5) {
                        ForEach(0..<3, id: \.self) { bx in
                            VStack(spacing: 0.7) {
                                ForEach(0..<3, id: \.self) { ly in
                                    HStack(spacing: 0.7) {
                                        ForEach(0..<3, id: \.self) { lx in
                                            let gx = bx * 3 + lx
                                            let gy = by * 3 + ly
                                            let cell = lookup["\(gx),\(gy)"]
                                            ZStack(alignment: .topTrailing) {
                                                Color(hex: cell?.bgHex ?? p.paperBg, fallback: Color(hex: p.paperBg))
                                                Text(cell?.text ?? "")
                                                    .font(.system(size: (cell?.type == "core" || cell?.type.hasPrefix("pillar") == true) ? 6.5 : 5.5, weight: (cell?.type == "core" || cell?.type.hasPrefix("pillar") == true) ? .bold : .regular))
                                                    .foregroundColor(Color(hex: cell?.textHex ?? p.ink, fallback: Color(hex: p.ink)))
                                                    .multilineTextAlignment(.center)
                                                    .lineLimit(2)
                                                    .padding(1.5)
                                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                                if cell?.isFocus == true {
                                                    Circle()
                                                        .fill(Color(hex: p.accent))
                                                        .frame(width: 3.5, height: 3.5)
                                                        .padding(1.5)
                                                }
                                            }
                                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                                        }
                                    }
                                }
                            }
                            .background(Color(hex: p.ruleHairline))
                        }
                    }
                }
            }
            .background(Color(hex: p.ruleStrong))
            .overlay(
                RoundedRectangle(cornerRadius: 3)
                    .stroke(Color(hex: p.ruleStrong), lineWidth: 1.5)
            )
            .clipShape(RoundedRectangle(cornerRadius: 3))
        }
        .padding(11)
        .widgetURL(URL(string: "youapp://open?tab=grid"))
        .containerBackground(Color(hex: p.paperBg), for: .widget)
    }
}

struct YUMiniMandalaWidget: Widget {
    let kind = "org.youapp.harada.widget.mini-mandala"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: YouTimelineProvider()) { entry in
            MiniMandalaView(snapshot: entry.snapshot)
        }
        .configurationDisplayName("Mini 9×9 Harada Sheet")
        .description("View your complete 81-box Harada sheet with custom colors and focus pins.")
        .supportedFamilies([.systemLarge])
        .contentMarginsDisabled()
    }
}

// MARK: - WIDGET 4: Streak Pulse & Ink Heatmap

struct StreakPulseView: View {
    let snapshot: YouWidgetSnapshot
    @Environment(\.widgetFamily) var family

    func heatColor(_ count: Int, _ p: YouWidgetPalette) -> Color {
        switch count {
        case ..<1: return Color(hex: p.heat0)
        case 1: return Color(hex: p.heat1)
        case 2: return Color(hex: p.heat2)
        case 3...4: return Color(hex: p.heat3)
        default: return Color(hex: p.heat4)
        }
    }

    var body: some View {
        let p = snapshot.palette
        let counts = snapshot.heatmapCounts.count >= 70
            ? Array(snapshot.heatmapCounts.suffix(70))
            : Array(repeating: 0, count: 70 - snapshot.heatmapCounts.count) + snapshot.heatmapCounts
        let weeks = family == .systemSmall ? 7 : 10
        let sliced = Array(counts.suffix(weeks * 7))

        VStack(alignment: .leading, spacing: 8) {
            PaperWidgetHeader(
                title: "Streak Pulse",
                trailing: snapshot.themeName,
                palette: p
            )

            HStack(spacing: 6) {
                VStack(spacing: 1) {
                    Text("\(snapshot.totalStamps)")
                        .font(.system(size: 16, weight: .bold, design: .serif))
                        .foregroundColor(Color(hex: p.accent))
                    Text("STAMPS")
                        .font(.system(size: 7.5, weight: .semibold))
                        .foregroundColor(Color(hex: p.inkMuted))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 5)
                .background(Color(hex: p.paperElevated))
                .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: p.ruleHairline), lineWidth: 0.8))
                .clipShape(RoundedRectangle(cornerRadius: 5))

                VStack(spacing: 1) {
                    Text("\(snapshot.bestStreak)d")
                        .font(.system(size: 16, weight: .bold, design: .serif))
                        .foregroundColor(Color(hex: p.ink))
                    Text("BEST")
                        .font(.system(size: 7.5, weight: .semibold))
                        .foregroundColor(Color(hex: p.inkMuted))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 5)
                .background(Color(hex: p.paperElevated))
                .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: p.ruleHairline), lineWidth: 0.8))
                .clipShape(RoundedRectangle(cornerRadius: 5))

                if family != .systemSmall {
                    VStack(spacing: 1) {
                        Text("\(snapshot.blindSpots)")
                            .font(.system(size: 16, weight: .bold, design: .serif))
                            .foregroundColor(Color(hex: snapshot.blindSpots > 0 ? p.decayInk : p.doneInk))
                        Text("BLIND SPOTS")
                            .font(.system(size: 7.5, weight: .semibold))
                            .foregroundColor(Color(hex: p.inkMuted))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 5)
                    .background(Color(hex: p.paperElevated))
                    .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: p.ruleHairline), lineWidth: 0.8))
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                }
            }

            // Ink Contribution Grid
            HStack(spacing: 3) {
                ForEach(0..<weeks, id: \.self) { w in
                    VStack(spacing: 3) {
                        ForEach(0..<7, id: \.self) { d in
                            let val = sliced[w * 7 + d]
                            RoundedRectangle(cornerRadius: 2)
                                .fill(heatColor(val, p))
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .padding(12)
        .widgetURL(URL(string: "youapp://open?tab=insights"))
        .containerBackground(Color(hex: p.paperBg), for: .widget)
    }
}

struct YUStreakPulseWidget: Widget {
    let kind = "org.youapp.harada.widget.streak-pulse"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: YouTimelineProvider()) { entry in
            StreakPulseView(snapshot: entry.snapshot)
        }
        .configurationDisplayName("Streak Pulse & Heatmap")
        .description("Track total ink stamps, your longest streak, Blind Spots, and ink heatmap.")
        .supportedFamilies([.systemSmall, .systemMedium])
        .contentMarginsDisabled()
    }
}

// MARK: - WIDGET 5: Reminders & 3-Line Micro-Journal

struct RemindersJournalView: View {
    let snapshot: YouWidgetSnapshot
    @Environment(\.widgetFamily) var family

    var body: some View {
        let p = snapshot.palette
        let activeReminders = snapshot.reminders.filter { $0.enabled }

        VStack(alignment: .leading, spacing: 8) {
            PaperWidgetHeader(
                title: "Reminders & Journal",
                trailing: snapshot.todayISO,
                palette: p
            )

            if family == .systemMedium {
                HStack(alignment: .top, spacing: 10) {
                    // Left: Reminders
                    VStack(alignment: .leading, spacing: 4) {
                        Text("UPCOMING NUDGES")
                            .font(.system(size: 8.5, weight: .bold))
                            .foregroundColor(Color(hex: p.accent))
                        if activeReminders.isEmpty {
                            Text("No reminders set")
                                .font(.system(size: 10.5, design: .serif))
                                .foregroundColor(Color(hex: p.inkMuted))
                        } else {
                            ForEach(activeReminders.prefix(3)) { r in
                                HStack(spacing: 5) {
                                    Text(r.timeHHMM)
                                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                                        .foregroundColor(Color(hex: p.accent))
                                    Text(r.title)
                                        .font(.system(size: 10.5))
                                        .foregroundColor(Color(hex: p.ink))
                                        .lineLimit(1)
                                }
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)

                    Rectangle()
                        .fill(Color(hex: p.ruleHairline))
                        .frame(width: 1)

                    // Right: Micro-Journal
                    VStack(alignment: .leading, spacing: 4) {
                        Text("3-LINE REFLECTION")
                            .font(.system(size: 8.5, weight: .bold))
                            .foregroundColor(Color(hex: p.accent))
                        journalLine(label: "Win", value: snapshot.journal?.win, p: p)
                        journalLine(label: "Priority", value: snapshot.journal?.tomorrowPriority, p: p)
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                // Large: Full reminders + complete 3-line reflection
                VStack(alignment: .leading, spacing: 6) {
                    Text("UPCOMING NUDGES")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(Color(hex: p.accent))
                    if activeReminders.isEmpty {
                        Text("Schedule daily nudges in YOU → Reminders.")
                            .font(.system(size: 11, design: .serif))
                            .foregroundColor(Color(hex: p.inkMuted))
                    } else {
                        ForEach(activeReminders.prefix(4)) { r in
                            HStack {
                                Text(r.timeHHMM)
                                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                                    .foregroundColor(Color(hex: p.accent))
                                Text(r.title)
                                    .font(.system(size: 11.5, weight: .medium))
                                    .foregroundColor(Color(hex: p.ink))
                                    .lineLimit(1)
                                Spacer()
                                Text(r.daysLabel)
                                    .font(.system(size: 9.5, design: .monospaced))
                                    .foregroundColor(Color(hex: p.inkMuted))
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color(hex: p.paperElevated))
                            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: p.ruleHairline), lineWidth: 0.7))
                            .clipShape(RoundedRectangle(cornerRadius: 5))
                        }
                    }

                    Divider().overlay(Color(hex: p.ruleHairline)).padding(.vertical, 2)

                    Text("TODAY’S 3-LINE MICRO-JOURNAL")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(Color(hex: p.accent))
                    journalLine(label: "1. Win", value: snapshot.journal?.win, p: p)
                    journalLine(label: "2. Bottleneck", value: snapshot.journal?.bottleneck, p: p)
                    journalLine(label: "3. Tomorrow’s #1", value: snapshot.journal?.tomorrowPriority, p: p)
                }
                Spacer(minLength: 0)
            }
        }
        .padding(12)
        .widgetURL(URL(string: "youapp://open?tab=reminders"))
        .containerBackground(Color(hex: p.paperBg), for: .widget)
    }

    @ViewBuilder
    private func journalLine(label: String, value: String?, p: YouWidgetPalette) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label)
                .font(.system(size: 8.5, weight: .semibold))
                .foregroundColor(Color(hex: p.inkMuted))
            Text((value ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Tap to reflect in YOU…" : value!)
                .font(.system(size: 11, design: .serif))
                .foregroundColor(Color(hex: (value ?? "").isEmpty ? p.inkMuted : p.ink))
                .lineLimit(2)
        }
    }
}

struct YURemindersJournalWidget: Widget {
    let kind = "org.youapp.harada.widget.reminders-journal"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: YouTimelineProvider()) { entry in
            RemindersJournalView(snapshot: entry.snapshot)
        }
        .configurationDisplayName("Reminders & Micro-Journal")
        .description("See your upcoming daily nudges alongside today’s 3-line reflection.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

// MARK: - Widget Bundle Entrypoint (Registers all 5 Widgets in macOS Widget Gallery!)

@main
struct YOUWidgetBundle: WidgetBundle {
    var body: some Widget {
        YUGoalCompassWidget()
        YUTodayTasksWidget()
        YUMiniMandalaWidget()
        YUStreakPulseWidget()
        YURemindersJournalWidget()
    }
}
