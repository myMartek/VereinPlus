import SwiftUI

/// Mitgliederliste mit Status, Suche, Auswahllisten, Gruppierung und Sortierung (wie Members.tsx am Desktop)
struct MembersPage: View {
    @State private var filter = "mitglieder"
    @State private var query = ""
    @State private var selection: [String: [String]] = MembersKept.selection
    @State private var group = MembersKept.group
    @State private var sort = "name"
    @State private var dir = 1

    private var args: MembersListArgs {
        MembersListArgs(filter: filter, query: query, selection: selection, group: group, sort: sort, dir: dir)
    }

    var body: some View {
        EngineView("members.list", args: args) { (data: MembersList) in
            MembersListContent(
                data: data,
                filter: $filter,
                query: query,
                selection: $selection,
                group: $group,
                sort: $sort,
                dir: $dir
            )
        }
        .navigationTitle("Mitglieder")
        .pageSearchable(text: $query, prompt: "Suchen")
        .onChange(of: selection) { _, value in MembersKept.selection = value }
        .onChange(of: group) { _, value in MembersKept.group = value }
    }
}

private struct MembersListContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.openURL) private var openURL
    let data: MembersList
    @Binding var filter: String
    let query: String
    @Binding var selection: [String: [String]]
    @Binding var group: String
    @Binding var sort: String
    @Binding var dir: Int

    @State private var mailing = false
    @State private var deleting: MembersRow?

    /// Breite der Liste; Spalten wie am Desktop erst, wenn sie auch hineinpassen (nicht schon bei „regular“)
    @State private var listWidth: CGFloat = 0
    /// Tabelle wie am Desktop (iPad, aufgeklapptes Duo); ab sehr großer Schrift die gestapelten Zeilen
    private var table: Bool {
        guard #available(iOS 17.4, *) else { return false }
        return sizeClass == .regular && listWidth >= 960 && !typeSize.isAccessibilitySize
    }

    var body: some View {
        list
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { listWidth = $0 }
            .safeAreaInset(edge: .top, spacing: 0) {
                // Ohne Liste (leere Auswahl) und über der Tabelle bleibt die Filterzeile oben stehen; sonst ist sie die
                // erste Zeile der Liste, damit großer Titel und Suche wie in iOS üblich mitscrollen
                if data.total > 0 && (data.shown == 0 || table) { header.background(.bar) }
            }
            .toolbar { toolbar }
            .sheet(isPresented: $mailing) {
                NavigationStack { MembersMailSheet(current: data.ids) }
            }
            .confirmationDialog(
                "„\(deleting?.name ?? "")“ löschen?",
                isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                titleVisibility: .visible,
                presenting: deleting
            ) { row in
                Button("Endgültig löschen", role: .destructive) { delete(row) }
                Button("Doch nicht", role: .cancel) {}
            } message: { _ in
                Text("Das Mitglied wird mit allen Angaben gelöscht.")
            }
    }

    // MARK: Liste

    @ViewBuilder
    private var list: some View {
        if data.total == 0 {
            ContentUnavailableView {
                Label("Noch keine Mitglieder", systemImage: "person.2")
            } description: {
                Text("Lege das erste Mitglied an oder übernimm eine vorhandene Liste aus Excel oder CSV.")
            } actions: {
                if model.pages.contains(.import) {
                    Button("Zum Import") { model.page = .import }
                }
            }
        } else if data.shown == 0 {
            if !query.isEmpty && !data.filtered {
                ContentUnavailableView.search(text: query)
            } else {
                ContentUnavailableView {
                    Label("Keine Mitglieder für diese Auswahl.", systemImage: "line.3.horizontal.decrease.circle")
                } actions: {
                    if data.filtered {
                        Button("Filter zurücksetzen", action: reset)
                    }
                }
            }
        } else if table {
            if #available(iOS 17.4, *) {
                MembersTable(
                    listWidth: listWidth,
                    data: data,
                    sort: sort,
                    dir: dir,
                    onSort: setSort,
                    open: open,
                    openPlayer: { model.openPlayer($0) },
                    menu: { rowMenu($0) })
            }
        } else {
            List {
                header
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
                ForEach(data.groups) { g in
                    Section {
                        ForEach(g.rows) { row in
                            rowView(row)
                        }
                    } header: {
                        if !data.group.isEmpty {
                            Text("\(Text(g.label).bold()) · \(g.rows.count)")
                                .textCase(nil)
                        }
                    }
                }
            }
        }
    }

    private func rowView(_ row: MembersRow) -> some View {
        // Als Knopf mit Pfeil, damit die Zeile als antippbar erkennbar ist; öffnet das Mitglied im Blatt
        Button { open(row) } label: {
            MembersCompactRow(row: row, limited: data.limited)
        }
        .tint(.primary)
        .swipeActions(edge: .leading) {
            if let url = MembersContact.phone(row.telefon) {
                Button { openURL(url) } label: { Label("Anrufen", systemImage: "phone") }
                    .tint(.green)
            }
            if let url = MembersContact.mail(row.email) {
                Button { openURL(url) } label: { Label("E-Mail", systemImage: "envelope") }
                    .tint(.blue)
            }
        }
        .swipeActions(edge: .trailing) {
            if data.canEdit {
                // Ohne Rolle, damit die Zeile erst nach der Rückfrage verschwindet
                Button { deleting = row } label: { Label("Löschen", systemImage: "trash") }
                    .tint(.red)
            }
        }
        .contextMenu { rowMenu(row) }
    }

    /// Kontextmenü einer Zeile, in Liste und Tabelle gleich
    @ViewBuilder
    private func rowMenu(_ row: MembersRow) -> some View {
        Button { open(row) } label: { Label(data.canEdit ? "Öffnen und bearbeiten" : "Öffnen", systemImage: "person.text.rectangle") }
        if let url = MembersContact.phone(row.telefon) {
            Button { openURL(url) } label: { Label("Anrufen", systemImage: "phone") }
        }
        if let url = MembersContact.mail(row.email) {
            Button { openURL(url) } label: { Label("E-Mail schreiben", systemImage: "envelope") }
        }
        if !row.einsaetze.isEmpty {
            Button { model.openPlayer(row.name) } label: { Label("Spielerstatistik öffnen", systemImage: "chart.bar.xaxis") }
        }
        if data.canEdit {
            Divider()
            Button(role: .destructive) { deleting = row } label: { Label("Löschen …", systemImage: "trash") }
        }
    }

    // MARK: Kopf mit Status und Zählern

    private var header: some View {
        VStack(spacing: 6) {
            ViewThatFits(in: .horizontal) {
                Picker("Status", selection: $filter) {
                    ForEach(data.segments, id: \.value) { s in
                        Text(s.title).tag(s.value)
                    }
                }
                .pickerStyle(.segmented)
                .fixedSize()
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(data.segments, id: \.value) { s in
                            MembersChip(title: s.title, selected: filter == s.value) { filter = s.value }
                        }
                    }
                    .padding(.horizontal)
                }
            }
            if data.filtered || !data.group.isEmpty {
                HStack {
                    Text("\(data.shown) von \(data.base)")
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                    Spacer()
                    Button("Zurücksetzen", action: reset)
                }
                .font(.subheadline)
                .padding(.horizontal)
            }
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
    }

    // MARK: Werkzeugleiste

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        if data.canEdit {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    model.openMember(Member())
                } label: {
                    Label("Neues Mitglied", systemImage: "plus")
                }
            }
        }
        if data.total > 0 {
            ToolbarItem(placement: .topBarTrailing) { filterMenu }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Menu {
                if data.total > 0 { sortMenu }
                Button {
                    mailing = true
                } label: {
                    Label("Verteiler …", systemImage: "envelope")
                }
                Divider()
                PageHelpButton(page: .mitglieder)
            } label: {
                Label("Mehr", systemImage: "ellipsis.circle")
            }
        }
    }

    private var filterMenu: some View {
        Menu {
            ForEach(data.facets) { facet in
                facetMenu(facet)
            }
            Divider()
            Picker(selection: $group) {
                Text("Nicht gruppiert").tag("")
                ForEach(data.facets) { f in
                    Text("Gruppiert nach \(f.label)").tag(f.key)
                }
            } label: {
                Label("Gruppieren", systemImage: "rectangle.3.group")
            }
            .pickerStyle(.menu)
            if data.filtered || !data.group.isEmpty {
                Divider()
                Button(role: .destructive, action: reset) {
                    Label("Zurücksetzen", systemImage: "arrow.counterclockwise")
                }
            }
        } label: {
            Label("Filter", systemImage: data.filtered ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
        }
    }

    /// Auswahlliste einer Eigenschaft; mehrere Werte lassen sich ankreuzen, das Menü bleibt dabei offen
    private func facetMenu(_ facet: MembersFacet) -> some View {
        let chosen = selection[facet.key] ?? []
        let names = facet.options.filter { chosen.contains($0.key) }.map(\.label)
        return Menu {
            if facet.options.isEmpty {
                Text("Keine Auswahl möglich")
            }
            ForEach(facet.options) { option in
                Toggle(isOn: Binding(
                    get: { chosen.contains(option.key) },
                    set: { on in choose(facet.key, option.key, on) }
                )) {
                    Text(option.label)
                    Text("\(option.count)")
                }
            }
            if !chosen.isEmpty {
                Divider()
                Button("Auswahl aufheben") { selection[facet.key] = nil }
            }
        } label: {
            Text(facet.label)
            if chosen.count == 1, let name = names.first {
                Text(name)
            } else if chosen.count > 1 {
                Text("\(chosen.count) gewählt")
            }
        }
        .menuActionDismissBehavior(.disabled)
    }

    private var sortMenu: some View {
        Menu {
            ForEach(data.sorts) { s in
                Button {
                    toggleSort(s.key)
                } label: {
                    if sort == s.key {
                        Label(s.label, systemImage: dir == 1 ? "arrow.up" : "arrow.down")
                    } else {
                        Text(s.label)
                    }
                }
            }
        } label: {
            Label("Sortieren", systemImage: "arrow.up.arrow.down")
        }
    }

    // MARK: Aktionen

    private func choose(_ facet: String, _ key: String, _ on: Bool) {
        var list = selection[facet] ?? []
        if on {
            if !list.contains(key) { list.append(key) }
        } else {
            list.removeAll { $0 == key }
        }
        selection[facet] = list.isEmpty ? nil : list
    }

    /// Wie ein Klick auf die Spaltenüberschrift am Desktop: gleiche Spalte dreht die Richtung, DWZ beginnt absteigend
    private func toggleSort(_ key: String) {
        if sort == key {
            dir = dir == 1 ? -1 : 1
        } else {
            sort = key
            dir = key == "dwz" ? -1 : 1
        }
    }

    /// Sortierung aus der Tabelle: gleiche Spalte übernimmt die Richtung, neue beginnt wie am Desktop
    private func setSort(_ key: String, _ ascending: Bool) {
        if sort == key {
            dir = ascending ? 1 : -1
        } else {
            toggleSort(key)
        }
    }

    private func reset() {
        selection = [:]
        group = ""
    }

    private func open(_ row: MembersRow) {
        guard let member = model.state?.members.first(where: { $0.id == row.id }) else { return }
        model.openMember(member)
    }

    private func delete(_ row: MembersRow) {
        model.perform("\(row.name) wurde gelöscht.") {
            try await model.run("deleteMember", row.id)
        }
    }
}

/// Statusfilter als Kapsel, wenn die Segmente nicht in die Breite passen
private struct MembersChip: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(selected ? .semibold : .regular))
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .foregroundStyle(selected ? Color(uiColor: .systemBackground) : Color.primary)
                .background(selected ? Color.accentColor : Color(.secondarySystemFill), in: Capsule())
                // Trefferfläche mindestens 44 pt hoch
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Angaben einer Zeile, aufbereitet für Liste und Tabelle
private extension MembersRow {
    /// DWZ ohne Index; die Engine liefert „DWZ – Index“
    var dwzWert: String { dwzTeile.wert }
    var dwzIndex: String { dwzTeile.index }

    private var dwzTeile: (wert: String, index: String) {
        let parts = dwz.components(separatedBy: "–").map { $0.trimmingCharacters(in: .whitespaces) }
        return (parts.first ?? "", parts.count > 1 ? parts[1] : "")
    }

    /// Einsätze ohne Zeitraum („12 Spiele“)
    var spiele: String { einsaetzeTeile.spiele }
    /// Zeitraum der Einsätze („2014–2025“), eigene Zeile in der Tabelle
    var zeitraum: String { einsaetzeTeile.zeitraum }

    private var einsaetzeTeile: (spiele: String, zeitraum: String) {
        let parts = einsaetze.split(separator: " ", maxSplits: 2).map(String.init)
        guard parts.count == 3 else { return (einsaetze, "") }
        return ("\(parts[0]) \(parts[1])", parts[2])
    }

    /// Nur Kennungen der Tabellenspalten; sortiert wird in der Engine
    var statusKey: String { status.rawValue }
    var alterKey: Int { alter ?? -1 }
}

/// iPhone: Name mit DWZ, darunter Status mit Funktion und eine Zeile Nebenangaben; der Pfeil zeigt, dass sich das Mitglied öffnet
private struct MembersCompactRow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let row: MembersRow
    let limited: Bool

    private var large: Bool { typeSize.isAccessibilitySize }

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                title
                let second = row.funktion.isEmpty ? details : row.funktion
                if large {
                    StatusBadge(status: row.status)
                    if !second.isEmpty {
                        Text(second).font(.subheadline).foregroundStyle(.secondary)
                    }
                } else {
                    HStack(spacing: 6) {
                        StatusBadge(status: row.status)
                        if !second.isEmpty {
                            Text(second).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                }
                if !row.funktion.isEmpty && !details.isEmpty {
                    Text(details).font(.caption).foregroundStyle(.secondary).lineLimit(large ? nil : 1)
                }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.forward")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
                .accessibilityHidden(true)
        }
        .padding(.vertical, 2)
    }

    /// Name und DWZ nebeneinander, bei sehr großer Schrift untereinander
    private var title: some View {
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
        return layout {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(row.name).fontWeight(.semibold)
                if row.anonym {
                    Image(systemName: "eye.slash")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .accessibilityLabel("Anonym")
                }
            }
            if !large { Spacer(minLength: 8) }
            if !row.dwzWert.isEmpty {
                (Text("DWZ ").foregroundStyle(.secondary) + Text(row.dwzWert))
                    .font(.subheadline)
                    .monospacedDigit()
            }
        }
    }

    private var details: String {
        var parts: [String] = []
        if !row.dwzIndex.isEmpty { parts.append("Index \(row.dwzIndex)") }
        if !row.nr.isEmpty { parts.append("Nr. \(row.nr)") }
        if let alter = row.alter { parts.append("\(alter) Jahre") }
        if !row.jahre.isEmpty { parts.append("\(row.jahre) im Verein") }
        if !row.ort.isEmpty { parts.append(row.ort) }
        if !row.einsaetze.isEmpty { parts.append(row.einsaetze) }
        return parts.joined(separator: " · ")
    }
}

/// iPad und aufgeklapptes Duo: Tabelle wie am Desktop. Spaltenköpfe sortieren, Spalten ohne Inhalt entfallen,
/// Antippen öffnet das Mitglied.
@available(iOS 17.4, *)
private struct MembersTable<RowMenu: View>: View {
    /// Verfügbare Breite der Liste, für das Weglassen breiter Spalten
    let listWidth: CGFloat
    let data: MembersList
    let sort: String
    let dir: Int
    /// Spalte und ob aufsteigend
    let onSort: (String, Bool) -> Void
    let open: (MembersRow) -> Void
    let openPlayer: (String) -> Void
    @ViewBuilder let menu: (MembersRow) -> RowMenu

    /// Spaltenbreiten wachsen mit der Schriftgröße
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 1

    private var rows: [MembersRow] { data.groups.flatMap(\.rows) }

    /// Spalte nur, wenn mindestens eine Zeile darin etwas zeigt
    private func has(_ value: (MembersRow) -> String) -> Bool {
        rows.contains { !value($0).isEmpty }
    }

    var body: some View {
        let showNr = has(\.nr)
        let showFunktion = has(\.funktion)
        let showDwz = has(\.dwz)
        let showAlter = !data.limited && rows.contains { $0.alter != nil }
        let showJahre = !data.limited && has(\.jahre)
        let showEinsaetze = has(\.einsaetze)
        // Schmale Fenster (iPad hochkant): erst Kontakt, dann Ort weglassen, damit die Spalten nicht abgeschnitten werden
        // (Summe der Mindestbreiten aller Spalten ≈ 1010 pt bei Standardschrift)
        let showOrt = has(\.ort) && listWidth >= 1040 * unit
        let showKontakt = has(\.kontakt) && listWidth >= 1180 * unit
        Table(of: MembersRow.self, selection: selection, sortOrder: sortOrder) {
            TableColumn("Status", sortUsing: Self.comparator("status")) { row in
                StatusBadge(status: row.status)
            }
            .width(min: 76 * unit, ideal: 90 * unit, max: 120 * unit)
            if showNr {
                TableColumn("Nr.", sortUsing: Self.comparator("nr")) { row in
                    Text(row.nr).foregroundStyle(.secondary).monospacedDigit()
                }
                .width(min: 40 * unit, ideal: 52 * unit, max: 80 * unit)
            }
            TableColumn("Name", sortUsing: Self.comparator("name")) { row in
                HStack(spacing: 4) {
                    Text(row.name).fontWeight(.semibold).foregroundStyle(.primary)
                    if row.anonym {
                        Image(systemName: "eye.slash").font(.caption).foregroundStyle(.tertiary).accessibilityLabel("Anonym")
                    }
                }
            }
            .width(min: 150 * unit, ideal: 210 * unit)
            if showFunktion {
                TableColumn("Funktion", sortUsing: Self.comparator("funktion")) { row in
                    Text(row.funktion).foregroundStyle(.secondary).lineLimit(2)
                }
                .width(min: 110 * unit, ideal: 170 * unit)
            }
            if showDwz {
                TableColumn("DWZ", sortUsing: Self.comparator("dwz")) { row in
                    (Text(row.dwzWert) + Text(row.dwzIndex.isEmpty ? "" : " – \(row.dwzIndex)").foregroundStyle(.secondary))
                        .monospacedDigit()
                        .accessibilityLabel(row.dwzIndex.isEmpty ? row.dwzWert : "\(row.dwzWert), Index \(row.dwzIndex)")
                }
                .width(min: 72 * unit, ideal: 96 * unit, max: 130 * unit)
            }
            if showAlter {
                TableColumn("Alter", sortUsing: Self.comparator("alter")) { row in
                    Text(row.alter.map(String.init) ?? "").monospacedDigit()
                }
                .width(min: 40 * unit, ideal: 50 * unit, max: 70 * unit)
            }
            if showJahre {
                TableColumn("Im Verein", sortUsing: Self.comparator("jahre")) { row in
                    Text(row.jahre).monospacedDigit()
                }
                .width(min: 64 * unit, ideal: 78 * unit, max: 110 * unit)
            }
            if showEinsaetze {
                TableColumn("Mannschaftskämpfe") { row in
                    if !row.einsaetze.isEmpty {
                        VStack(alignment: .leading, spacing: 1) {
                            Button(row.spiele) { openPlayer(row.name) }
                                .buttonStyle(.borderless)
                                .accessibilityHint("Spielerstatistik öffnen")
                            if !row.zeitraum.isEmpty {
                                Text(row.zeitraum).font(.caption).foregroundStyle(.secondary).monospacedDigit()
                            }
                        }
                    }
                }
                .width(min: 100 * unit, ideal: 130 * unit, max: 170 * unit)
            }
            if showOrt {
                TableColumn("Ort", sortUsing: Self.comparator("ort")) { row in
                    Text(row.ort)
                }
                .width(min: 80 * unit, ideal: 120 * unit)
            }
            if showKontakt {
                TableColumn("Kontakt") { row in
                    Text(row.kontakt).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                }
                .width(min: 120 * unit, ideal: 220 * unit)
            }
        } rows: {
            ForEach(data.groups) { g in
                if data.group.isEmpty {
                    ForEach(g.rows) { TableRow($0) }
                } else {
                    Section {
                        ForEach(g.rows) { TableRow($0) }
                    } header: {
                        Text("\(Text(g.label).bold()) · \(g.rows.count)")
                    }
                }
            }
        }
        .font(.subheadline)
        .contextMenu(forSelectionType: String.self) { ids in
            if ids.count == 1, let id = ids.first, let row = rows.first(where: { $0.id == id }) {
                menu(row)
            }
        }
    }

    /// Antippen wählt nicht aus, sondern öffnet das Mitglied
    private var selection: Binding<String?> {
        Binding {
            nil
        } set: { id in
            if let id, let row = rows.first(where: { $0.id == id }) { open(row) }
        }
    }

    /// Sortierung der Engine als Spaltenkennung für die Tabelle und zurück
    private var sortOrder: Binding<[KeyPathComparator<MembersRow>]> {
        Binding {
            var current = Self.comparator(sort)
            current.order = dir == 1 ? .forward : .reverse
            return [current]
        } set: { list in
            guard let first = list.first,
                  let key = Self.keys.first(where: { Self.comparator($0).keyPath == first.keyPath })
            else { return }
            onSort(key, first.order == .forward)
        }
    }

    private static var keys: [String] { ["status", "nr", "name", "funktion", "dwz", "alter", "jahre", "ort"] }

    /// DWZ beginnt wie am Desktop absteigend
    private static func comparator(_ key: String) -> KeyPathComparator<MembersRow> {
        let order: SortOrder = key == "dwz" ? .reverse : .forward
        switch key {
        case "status": return KeyPathComparator(\MembersRow.statusKey, order: order)
        case "nr": return KeyPathComparator(\MembersRow.nr, order: order)
        case "funktion": return KeyPathComparator(\MembersRow.funktion, order: order)
        case "dwz": return KeyPathComparator(\MembersRow.dwz, order: order)
        case "alter": return KeyPathComparator(\MembersRow.alterKey, order: order)
        case "jahre": return KeyPathComparator(\MembersRow.jahre, order: order)
        case "ort": return KeyPathComparator(\MembersRow.ort, order: order)
        default: return KeyPathComparator(\MembersRow.name, order: order)
        }
    }
}
