import SwiftUI

/// Kalender des Vereins: Spieltage aus den Spielplänen, eigene Termine, Geburtstage und Jubiläen
struct CalendarPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var year: Int
    @State private var month: Int
    @State private var kinds = Set(CalendarKind.allCases.map(\.rawValue))
    /// Gewählter Tag (ISO); nil zeigt alle Einträge des Monats
    @State private var selected: String?
    @State private var editing: CalendarEditing?
    @State private var deleting: ClubEvent?
    /// Blatt für den Abgleich mit dem Kalender des Geräts
    @State private var syncing = false
    /// Blatt für das Kalender-Abo (Link für Outlook, Google- und Apple-Kalender)
    @State private var subscribing = false
    /// Monatsraster oder Liste der eigenen Termine
    @State private var mode = CalendarMode.monat
    /// Breite der Seite; großes Raster mit Liste daneben erst ab genug Platz
    @State private var width: CGFloat = 0

    init() {
        let now = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: Date())
        _year = State(initialValue: now.year ?? 2026)
        _month = State(initialValue: (now.month ?? 1) - 1)
    }

    private var args: CalendarArgs {
        CalendarArgs(year: year, month: month, kinds: CalendarKind.allCases.map(\.rawValue).filter { kinds.contains($0) })
    }

    @ViewBuilder
    private var content: some View {
        switch mode {
        case .monat:
            EngineView("calendar.month", args: args) { (data: CalendarMonthData) in
                layout(data)
                    .toolbar { toolbar(data) }
            }
        case .liste:
            CalendarListView(kinds: $kinds) { editing = CalendarEditing(event: $0) }
        }
    }

    private var modePicker: some View {
        Picker("Ansicht", selection: $mode) {
            ForEach(CalendarMode.allCases) { Text($0.label).tag($0) }
        }
        .pickerStyle(.segmented)
        .padding(.horizontal)
        .padding(.vertical, 8)
        // Auf dem Seitengrund wie die Leiste der Mannschaftskämpfe
        .background(Color.page)
        .accessibilityIdentifier("calendar.mode")
    }

    var body: some View {
        content
        .safeAreaInset(edge: .top, spacing: 0) { modePicker }
        .navigationTitle("Kalender")
        .sheet(item: $editing) { item in
            NavigationStack { CalendarEventSheet(event: item.event) }
        }
        .sheet(isPresented: $syncing) {
            NavigationStack { CalendarSyncSheet() }
                .appMessages()
        }
        .sheet(isPresented: $subscribing) {
            NavigationStack { CalendarFeedSheet() }
                .appMessages()
        }
        .confirmationDialog(
            "Termin löschen?",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible,
            presenting: deleting
        ) { event in
            Button("Löschen", role: .destructive) {
                model.perform("Termin gelöscht.") { try await model.run("deleteEvent", event.id) }
            }
        } message: { event in
            Text(event.wiederholung == "woechentlich" ? "„\(event.titel)“ wird mit allen Wiederholungen gelöscht." : "„\(event.titel)“ wird gelöscht.")
        }
    }

    // MARK: Aufbau

    @ViewBuilder
    private func layout(_ data: CalendarMonthData) -> some View {
        Group {
            if sizeClass == .regular && width >= 900 {
                HStack(spacing: 0) {
                    ScrollView {
                        grid(data, compact: false).padding()
                    }
                    Divider()
                    List { entries(data) }
                        .frame(width: 360)
                }
            } else {
                List {
                    Section {
                        grid(data, compact: true)
                    }
                    entries(data)
                }
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    private func grid(_ data: CalendarMonthData, compact: Bool) -> some View {
        CalendarGrid(
            data: data,
            compact: compact,
            selected: $selected,
            step: step,
            today: goToday,
            open: { open($0, data) },
            new: data.darfBearbeiten ? { day in editing = CalendarEditing(event: ClubEvent(datum: day)) } : nil
        )
    }

    @ViewBuilder
    private func entries(_ data: CalendarMonthData) -> some View {
        let shown = selected.map { day in data.eintraege.filter { $0.datum == day } } ?? data.eintraege
        Section {
            if shown.isEmpty {
                Text("Keine Einträge").foregroundStyle(.secondary)
            }
            ForEach(shown) { entry in
                row(entry, data: data)
            }
        } header: {
            HStack {
                if let selected {
                    Text(Self.dayTitle(selected))
                    Spacer()
                    Button("Ganzer Monat") { self.selected = nil }
                        .font(.footnote)
                        .textCase(nil)
                } else {
                    Text("\(data.monat) · \(data.eintraege.count)")
                }
            }
        } footer: {
            if !data.spielplan && kinds.contains(CalendarKind.spiel.rawValue) {
                Button("Spielplan laden, damit die Spieltage erscheinen") { model.page = .spielplan }
                    .font(.footnote)
            }
        }
    }

    @ViewBuilder
    private func row(_ entry: CalendarEntry, data: CalendarMonthData) -> some View {
        let event = event(for: entry)
        let editable = event != nil && data.darfBearbeiten
        let tappable = editable || entry.art == CalendarKind.spiel.rawValue
        let content = CalendarEntryRow(entry: entry, showDate: selected == nil, tappable: tappable)
        Group {
            if tappable {
                Button { open(entry, data) } label: { content }
                    .tint(.primary)
            } else {
                content
            }
        }
        .swipeActions {
            if editable, let event {
                Button(role: .destructive) { deleting = event } label: { Label("Löschen", systemImage: "trash") }
                Button { editing = CalendarEditing(event: event) } label: { Label("Bearbeiten", systemImage: "pencil") }
                    .tint(.blue)
            }
        }
        .contextMenu {
            if editable, let event {
                Button { editing = CalendarEditing(event: event) } label: { Label("Bearbeiten", systemImage: "pencil") }
                Button(role: .destructive) { deleting = event } label: { Label("Löschen", systemImage: "trash") }
            } else if entry.art == CalendarKind.spiel.rawValue {
                Button { model.page = .spielplan } label: { Label("Zu den Spielplänen", systemImage: "calendar") }
            }
        }
    }

    @ToolbarContentBuilder
    private func toolbar(_ data: CalendarMonthData) -> some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            CalendarKindsMenu(kinds: $kinds)
            Menu {
                Button {
                    exportIcs()
                } label: {
                    Label("Kalenderdatei teilen …", systemImage: "square.and.arrow.up")
                }
                .help("Die gewählten Einträge für ein Jahr als Kalenderdatei teilen")
                Button {
                    syncing = true
                } label: {
                    Label("Mit iPhone-Kalender abgleichen …", systemImage: "calendar.badge.plus")
                }
                if model.state?.sync != nil {
                    Button {
                        subscribing = true
                    } label: {
                        Label("Kalender abonnieren …", systemImage: "link")
                    }
                }
            } label: {
                Label("Exportieren", systemImage: "square.and.arrow.up")
            }
            if data.darfBearbeiten {
                Button {
                    editing = CalendarEditing(event: ClubEvent(datum: selected ?? data.neu))
                } label: {
                    Label("Termin", systemImage: "plus")
                }
            }
        }
    }

    // MARK: Aktionen

    private func step(_ delta: Int) {
        let total = year * 12 + month + delta
        year = total / 12
        month = total % 12
        selected = nil
    }

    private func goToday() {
        let now = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: Date())
        year = now.year ?? year
        month = (now.month ?? 1) - 1
        selected = Fmt.iso(Date())
    }

    private func event(for entry: CalendarEntry) -> ClubEvent? {
        guard entry.art == CalendarKind.termin.rawValue, !entry.eventId.isEmpty else { return nil }
        return model.state?.events.first { $0.id == entry.eventId }
    }

    /// Termin bearbeiten oder zum Spielplan, wie am Desktop
    private func open(_ entry: CalendarEntry, _ data: CalendarMonthData) {
        if let event = event(for: entry) {
            if data.darfBearbeiten { editing = CalendarEditing(event: event) }
        } else if entry.art == CalendarKind.spiel.rawValue {
            model.page = .spielplan
        }
    }

    /// Kalenderdatei mit den gewählten Einträgen für ein Jahr ab dem gezeigten Monat
    private func exportIcs() {
        let args = args
        model.perform {
            let file: CalendarIcsFile = try await model.view("calendar.ics", args)
            let shared: Bool = try await model.call("exportText", file.name, file.text)
            if shared {
                model.showToast("\(file.anzahl) Einträge exportiert. Die Datei lässt sich im Kalender von Handy oder Rechner öffnen.")
            }
        }
    }

    static func dayTitle(_ iso: String) -> String {
        guard let date = Fmt.date(iso) else { return iso }
        return date.formatted(.dateTime.weekday(.wide).day().month(.wide).locale(Locale(identifier: "de_DE")))
    }
}

/// Monatsraster ab Montag. Kompakt: Tageszahl mit Punkten je Art, tippen wählt den Tag.
/// Breit: wie am Desktop mit bis zu vier Einträgen je Tag.
private struct CalendarGrid: View {
    let data: CalendarMonthData
    let compact: Bool
    @Binding var selected: String?
    let step: (Int) -> Void
    let today: () -> Void
    let open: (CalendarEntry) -> Void
    /// Neuer Termin an einem Tag; nil ohne Recht
    let new: ((String) -> Void)?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .callout) private var dayCircle: CGFloat = 34

    private static let weekdays = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]

    private var byDay: [String: [CalendarEntry]] {
        Dictionary(grouping: data.eintraege, by: \.datum)
    }

    var body: some View {
        let days = byDay
        VStack(spacing: 10) {
            HStack {
                Text(data.titel).font(.title3.weight(.semibold))
                Spacer()
                Button("Heute", action: today)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                // Trefferfläche 44 × 44 pt
                Button {
                    step(-1)
                } label: {
                    Image(systemName: "chevron.left")
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Voriger Monat")
                Button {
                    step(1)
                } label: {
                    Image(systemName: "chevron.right")
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Nächster Monat")
            }
            .buttonStyle(.borderless)
            // Festes Raster statt LazyVGrid: ein Lazy-Container in einer List-Zeile gerät in eine Layout-Schleife
            let slots: [Int?] = Array(repeating: nil, count: data.versatz) + (1...max(data.tage, 1)).map { Optional($0) }
            let padded = slots + Array(repeating: nil, count: (7 - slots.count % 7) % 7)
            Grid(horizontalSpacing: compact ? 0 : 4, verticalSpacing: compact ? 6 : 4) {
                GridRow {
                    ForEach(Self.weekdays, id: \.self) { day in
                        Text(day).font(.caption.weight(.semibold)).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                    }
                }
                ForEach(0..<(padded.count / 7), id: \.self) { week in
                    GridRow {
                        ForEach(0..<7, id: \.self) { k in
                            if let d = padded[week * 7 + k] {
                                cell(day: d, iso: "\(data.von.prefix(8))\(String(format: "%02d", d))", list: days["\(data.von.prefix(8))\(String(format: "%02d", d))"] ?? [])
                                    .frame(maxWidth: .infinity)
                            } else {
                                Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                            }
                        }
                    }
                }
            }
        }
        .contentShape(Rectangle())
        .simultaneousGesture(
            DragGesture(minimumDistance: 30).onEnded { value in
                guard abs(value.translation.width) > abs(value.translation.height) * 1.5, abs(value.translation.width) > 60 else { return }
                withAnimation(reduceMotion ? nil : .snappy) { step(value.translation.width < 0 ? 1 : -1) }
            }
        )
    }

    @ViewBuilder
    private func cell(day: Int, iso: String, list: [CalendarEntry]) -> some View {
        let isToday = iso == data.heute
        let isSelected = iso == selected
        Group {
            if compact {
                Button {
                    selected = isSelected ? nil : iso
                } label: {
                    VStack(spacing: 3) {
                        Text("\(day)")
                            .font(.callout.weight(isToday ? .bold : .regular))
                            .monospacedDigit()
                            .minimumScaleFactor(0.6)
                            .foregroundStyle(isToday ? Color(uiColor: .systemBackground) : Color.primary)
                            // Wächst mit der Schrift, aber nur so weit, wie sieben Tage nebeneinander passen
                            .frame(width: min(dayCircle, 46), height: min(dayCircle, 46))
                            .background {
                                if isToday {
                                    Circle().fill(Color.accentColor)
                                } else if isSelected {
                                    Circle().fill(Color.accentColor.opacity(0.18))
                                }
                            }
                        HStack(spacing: 3) {
                            ForEach(kinds(list), id: \.self) { art in
                                Circle().fill(CalendarKind.color(art)).frame(width: 5, height: 5)
                            }
                        }
                        .frame(height: 5)
                    }
                    // Ganze Zelle antippbar, mindestens 44 pt hoch
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(day)")
                        .font(.subheadline.weight(isToday ? .bold : .medium))
                        .monospacedDigit()
                        .foregroundStyle(isToday ? Color(uiColor: .systemBackground) : Color.primary)
                        .frame(minWidth: 24, minHeight: 24)
                        .background { if isToday { Circle().fill(Color.accentColor) } }
                    ForEach(list.prefix(4)) { entry in
                        Button { open(entry) } label: {
                            HStack(spacing: 3) {
                                if !entry.zeit.isEmpty { Text(entry.zeit).foregroundStyle(.secondary) }
                                Text(entry.kurz)
                            }
                            .font(.caption2)
                            .lineLimit(1)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(CalendarKind.color(entry.art).opacity(0.15), in: RoundedRectangle(cornerRadius: 4))
                            .overlay(alignment: .leading) {
                                Rectangle().fill(CalendarKind.color(entry.art)).frame(width: 2)
                            }
                        }
                        .buttonStyle(.plain)
                        .help([entry.titel, entry.zeile].filter { !$0.isEmpty }.joined(separator: " · "))
                    }
                    if list.count > 4 {
                        Text("+\(list.count - 4) weitere").font(.caption2).foregroundStyle(.secondary)
                    }
                }
                .padding(4)
                .frame(maxWidth: .infinity, minHeight: 96, alignment: .topLeading)
                .background(isSelected ? Color.accentColor.opacity(0.12) : Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 8))
                .contentShape(Rectangle())
                .onTapGesture { selected = isSelected ? nil : iso }
            }
        }
        .accessibilityLabel("\(CalendarPage.dayTitle(iso)), \(list.isEmpty ? "keine Einträge" : list.count == 1 ? "1 Eintrag" : "\(list.count) Einträge")")
        .contextMenu {
            if let new {
                Button { new(iso) } label: { Label("Neuer Termin", systemImage: "plus") }
            }
        }
    }

    /// Arten eines Tages in fester Reihenfolge, je einmal
    private func kinds(_ list: [CalendarEntry]) -> [String] {
        CalendarKind.allCases.map(\.rawValue).filter { art in list.contains { $0.art == art } }
    }
}

struct CalendarEntryRow: View {
    let entry: CalendarEntry
    let showDate: Bool
    let tappable: Bool
    /// In der Liste steht der Wochentag vor dem Tag
    var weekday = false
    /// Breite der Datumsspalte wächst mit der Schrift
    @ScaledMetric(relativeTo: .subheadline) private var dateWidth: CGFloat = 48
    @ScaledMetric(relativeTo: .subheadline) private var weekdayWidth: CGFloat = 74

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            if showDate {
                Text(weekday ? "\(entry.wochentag) \(entry.tag)" : entry.tag)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
                    .frame(width: weekday ? weekdayWidth : dateWidth, alignment: .leading)
            }
            Circle().fill(CalendarKind.color(entry.art)).frame(width: 9, height: 9)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.titel).fontWeight(tappable ? .medium : .regular)
                if !entry.zeile.isEmpty {
                    Text(entry.zeile).font(.footnote).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
    }
}

/// Welche Arten der Kalender zeigt; gilt für Monat und Liste
struct CalendarKindsMenu: View {
    @Binding var kinds: Set<String>

    var body: some View {
        Menu {
            ForEach(CalendarKind.allCases) { kind in
                Toggle(kind.label, isOn: Binding(
                    get: { kinds.contains(kind.rawValue) },
                    set: { on in
                        if on { kinds.insert(kind.rawValue) } else { kinds.remove(kind.rawValue) }
                    }
                ))
            }
        } label: {
            Label(
                "Anzeigen",
                systemImage: kinds.count == CalendarKind.allCases.count
                    ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill"
            )
        }
    }
}
