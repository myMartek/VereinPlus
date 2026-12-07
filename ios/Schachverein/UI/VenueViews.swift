import CoreLocation
import MapKit
import SwiftUI

// Spielstätten: Zeile mit Knöpfen „Apple Karten“ / „Google Maps“ und Kartenvorschau (MapKit, Adresse per CLGeocoder)

/// Name und Adresse der Spielstätte, darunter die Knöpfe für die Karten-Apps
struct VenueRow: View {
    let venue: ScheduleVenue
    /// Ohne Name nur die Adresse (etwa wenn der Name schon darüber steht)
    var showName = true

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "mappin.and.ellipse")
                    .foregroundStyle(.tint)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    if showName, !venue.name.isEmpty {
                        Text(venue.name).fontWeight(.medium)
                    }
                    if !venue.adresse.isEmpty {
                        Text(venue.adresse).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if !venue.verein.isEmpty {
                        Text(venue.verein).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .textSelection(.enabled)
            }
            VenueButtons(venue: venue)
        }
        .padding(.vertical, 2)
    }
}

/// „Apple Karten“ und „Google Maps“; in einer Listenzeile einzeln antippbar
struct VenueButtons: View {
    let venue: ScheduleVenue
    @Environment(\.openURL) private var openURL

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { buttons }
            VStack(alignment: .leading, spacing: 8) { buttons }
        }
    }

    @ViewBuilder
    private var buttons: some View {
        Button {
            open(venue.karten.apple)
        } label: {
            Label("Apple Karten", systemImage: "map")
        }
        .buttonStyle(.bordered)
        Button {
            open(venue.karten.google)
        } label: {
            Label("Google Maps", systemImage: "globe")
        }
        .buttonStyle(.bordered)
    }

    private func open(_ link: String) {
        if let url = URL(string: link), url.scheme == "https" { openURL(url) }
    }
}

/// Kleine Karte mit Markierung; die Adresse wird einmal geokodiert und auf dem Gerät gemerkt
struct VenueMap: View {
    let venue: ScheduleVenue
    var height: CGFloat = 180

    @State private var coordinate: CLLocationCoordinate2D?
    @State private var failed = false
    @Environment(\.openURL) private var openURL

    private var query: String { venue.adresse.isEmpty ? venue.name : venue.adresse }

    var body: some View {
        Group {
            if let coordinate {
                Map(initialPosition: .region(MKCoordinateRegion(center: coordinate, latitudinalMeters: 900, longitudinalMeters: 900)),
                    interactionModes: []) {
                    Marker(venue.name.isEmpty ? "Spielstätte" : venue.name, coordinate: coordinate)
                }
                .id("\(coordinate.latitude),\(coordinate.longitude)")
                .onTapGesture {
                    if let url = URL(string: venue.karten.apple) { openURL(url) }
                }
                .accessibilityLabel("Karte: \(venue.text)")
                .accessibilityHint("Öffnet Apple Karten")
            } else if failed {
                Label("Keine Kartenvorschau für diese Adresse", systemImage: "map")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(height: height)
        .frame(maxWidth: .infinity)
        .background(.background.secondary)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .task(id: query) {
            failed = false
            coordinate = nil
            if let c = await GeocodeCache.shared.coordinate(for: query) {
                coordinate = c
            } else {
                failed = true
            }
        }
    }
}

/// Geokodierung über CLGeocoder mit Zwischenspeicher auf dem Gerät (öffentliche Adressen der Spielstätten)
@MainActor
final class GeocodeCache {
    static let shared = GeocodeCache()

    private struct Entry: Codable {
        var lat: Double?
        var lon: Double?
        /// Zeitpunkt eines Fehlschlags; nach 7 Tagen neuer Versuch
        var failedAt: Date?
    }

    /// Ergebnis einer Abfrage; Koordinate nil: Adresse nicht gefunden
    private struct Lookup: Sendable {
        let coordinate: CLLocationCoordinate2D?
    }

    private let key = "geocode.v1"
    private var entries: [String: Entry]
    private var running: [String: Task<Lookup?, Never>] = [:]

    private init() {
        if let data = UserDefaults.standard.data(forKey: key),
           let decoded = try? JSONDecoder().decode([String: Entry].self, from: data) {
            entries = decoded
        } else {
            entries = [:]
        }
    }

    func coordinate(for address: String) async -> CLLocationCoordinate2D? {
        let query = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return nil }
        if let e = entries[query] {
            if let lat = e.lat, let lon = e.lon { return CLLocationCoordinate2D(latitude: lat, longitude: lon) }
            if let failed = e.failedAt, Date().timeIntervalSince(failed) < 7 * 24 * 3600 { return nil }
        }
        if let task = running[query] { return await task.value?.coordinate }
        let task = Task<Lookup?, Never> {
            do {
                let placemarks = try await CLGeocoder().geocodeAddressString(query, in: nil, preferredLocale: Locale(identifier: "de_DE"))
                return Lookup(coordinate: placemarks.first?.location?.coordinate)
            } catch let error as CLError where error.code == .network {
                // Ohne Netz nichts merken, beim nächsten Mal neu versuchen
                return nil
            } catch {
                return Lookup(coordinate: nil)
            }
        }
        running[query] = task
        let lookup = await task.value
        running[query] = nil
        guard let lookup else { return nil }
        if let c = lookup.coordinate {
            entries[query] = Entry(lat: c.latitude, lon: c.longitude)
        } else {
            entries[query] = Entry(failedAt: Date())
        }
        if let data = try? JSONEncoder().encode(entries) { UserDefaults.standard.set(data, forKey: key) }
        return lookup.coordinate
    }
}
