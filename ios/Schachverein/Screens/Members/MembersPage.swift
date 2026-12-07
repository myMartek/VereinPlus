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
        .searchable(text: $query, prompt: "Suchen")
        .onChange(of: selection) { _, value in MembersKept.selection = value }
        .onChange(of: group) { _, value in MembersKept.group = value }
    }
}

private struct MembersListContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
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
    private var wide: Bool { sizeClass == .regular && listWidth >= 960 }

    var body: some View {
        list
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { listWidth = $0 }
            .safeAreaInset(edge: .top, spacing: 0) {
                // Ohne Liste (leere Auswahl) bleibt die Filterzeile oben stehen; sonst ist sie die erste Zeile der Liste,
                // damit großer Titel und Suche wie in iOS üblich mitscrollen
                if data.total > 0 && data.shown == 0 { header.background(.bar) }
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
        } else {
            List {
                header
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
                if wide {
                    MembersColumnsHeader(limited: data.limited, sort: sort, dir: dir, onSort: toggleSort)
                }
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
            .listStyle(.plain)
        }
    }

    private func rowView(_ row: MembersRow) -> some View {
        Group {
            if wide {
                MembersWideRow(row: row, limited: data.limited) { model.openPlayer(row.name) }
            } else {
                MembersCompactRow(row: row, limited: data.limited)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { open(row) }
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { open(row) }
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
        .contextMenu {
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
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .foregroundStyle(selected ? Color(uiColor: .systemBackground) : Color.primary)
                .background(selected ? Color.accentColor : Color(.secondarySystemFill), in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// iPhone: Name und DWZ, darunter Funktion und Nebenangaben
private struct MembersCompactRow: View {
    let row: MembersRow
    let limited: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text(row.name).fontWeight(.semibold)
                if row.anonym {
                    Image(systemName: "eye.slash")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .accessibilityLabel("Anonym")
                }
                Spacer()
                if !row.dwz.isEmpty {
                    Text(row.dwz).monospacedDigit()
                }
            }
            if !row.funktion.isEmpty {
                Text(row.funktion).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
            HStack(spacing: 6) {
                StatusBadge(status: row.status)
                Text(details).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            if !row.einsaetze.isEmpty {
                Label(row.einsaetze, systemImage: "trophy")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }

    private var details: String {
        var parts: [String] = []
        if !row.nr.isEmpty { parts.append("Nr. \(row.nr)") }
        if let alter = row.alter { parts.append("\(alter) Jahre") }
        if !row.jahre.isEmpty { parts.append("\(row.jahre) im Verein") }
        if !row.ort.isEmpty { parts.append(row.ort) }
        return parts.joined(separator: " · ")
    }
}

/// Spaltenbreiten der breiten Darstellung (iPad, aufgeklapptes Duo)
private enum MembersColumns {
    static let status: CGFloat = 92
    static let nr: CGFloat = 54
    static let dwz: CGFloat = 92
    static let alter: CGFloat = 44
    static let jahre: CGFloat = 70
    static let einsaetze: CGFloat = 130
    static let ort: CGFloat = 110
}

/// Überschriften wie die Tabelle am Desktop; Tippen sortiert
private struct MembersColumnsHeader: View {
    let limited: Bool
    let sort: String
    let dir: Int
    let onSort: (String) -> Void

    var body: some View {
        HStack(spacing: 10) {
            column("status", "Status").frame(width: MembersColumns.status, alignment: .leading)
            column("nr", "Nr.").frame(width: MembersColumns.nr, alignment: .trailing)
            column("name", "Name").frame(minWidth: 190, maxWidth: .infinity, alignment: .leading)
            column("funktion", "Funktion").frame(maxWidth: .infinity, alignment: .leading)
            column("dwz", "DWZ").frame(width: MembersColumns.dwz, alignment: .trailing)
            if !limited {
                column("alter", "Alter").frame(width: MembersColumns.alter, alignment: .trailing)
                column("jahre", "Im Verein").frame(width: MembersColumns.jahre, alignment: .trailing)
            }
            Text("Mannschaftskämpfe").frame(width: MembersColumns.einsaetze, alignment: .leading)
            column("ort", "Ort").frame(width: MembersColumns.ort, alignment: .leading)
            Text("Kontakt").frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }

    private func column(_ key: String, _ label: String) -> some View {
        Button {
            onSort(key)
        } label: {
            HStack(spacing: 2) {
                Text(label)
                if sort == key {
                    Image(systemName: dir == 1 ? "arrow.up" : "arrow.down")
                }
            }
        }
        .buttonStyle(.borderless)
        .tint(.secondary)
    }
}

/// Zeile wie in der Tabelle am Desktop
private struct MembersWideRow: View {
    let row: MembersRow
    let limited: Bool
    let openPlayer: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            StatusBadge(status: row.status).frame(width: MembersColumns.status, alignment: .leading)
            Text(row.nr).foregroundStyle(.secondary).monospacedDigit()
                .frame(width: MembersColumns.nr, alignment: .trailing)
            HStack(spacing: 4) {
                Text(row.name).fontWeight(.semibold)
                if row.anonym {
                    Image(systemName: "eye.slash").font(.caption).foregroundStyle(.tertiary).accessibilityLabel("Anonym")
                }
            }
            .frame(minWidth: 190, maxWidth: .infinity, alignment: .leading)
            Text(row.funktion).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
            Text(row.dwz).monospacedDigit().frame(width: MembersColumns.dwz, alignment: .trailing)
            if !limited {
                Text(row.alter.map(String.init) ?? "").monospacedDigit()
                    .frame(width: MembersColumns.alter, alignment: .trailing)
                Text(row.jahre).monospacedDigit()
                    .frame(width: MembersColumns.jahre, alignment: .trailing)
            }
            Group {
                if row.einsaetze.isEmpty {
                    Text("")
                } else {
                    Button(row.einsaetze, action: openPlayer)
                        .buttonStyle(.borderless)
                        .accessibilityHint("Spielerstatistik öffnen")
                }
            }
            .frame(width: MembersColumns.einsaetze, alignment: .leading)
            Text(row.ort).frame(width: MembersColumns.ort, alignment: .leading)
            Text(row.kontakt).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.subheadline)
        .lineLimit(1)
    }
}
