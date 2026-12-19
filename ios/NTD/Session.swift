import AuthenticationServices
import CryptoKit
import SwiftUI
import UIKit

/// Sign-in: Google login runs in a system browser sheet (Google blocks it inside web views).
/// The server then hands out a long-lived device token (stored in the keychain, shared with the widgets).
@MainActor
final class Session: ObservableObject {
    static let shared = Session()

    @Published private(set) var token: String? = Keychain.get("token")
    @Published var error: String?
    @Published var busy = false

    func login(using auth: WebAuthenticationSession) async {
        error = nil
        busy = true
        defer { busy = false }
        let verifier = Self.randomString()
        let challenge = Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        var comps = URLComponents(url: NTD.url("/auth/native/start"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
        do {
            let callback = try await auth.authenticate(using: comps.url!, callbackURLScheme: "ntd", preferredBrowserSession: .shared)
            let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
            if let message = items.first(where: { $0.name == "error" })?.value {
                error = message
                return
            }
            guard let code = items.first(where: { $0.name == "code" })?.value else {
                error = "Anmeldung unvollständig – bitte nochmal versuchen."
                return
            }
            let res = try await API.json("/native/exchange", method: "POST", body: [
                "code": code,
                "verifier": verifier,
                "name": UIDevice.current.name,
                "model": UIDevice.current.model,
            ])
            guard let newToken = res["token"] as? String else {
                error = "Keine Antwort vom Server."
                return
            }
            Keychain.set("token", newToken)
            token = newToken
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
            // user closed the sheet
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Device token was revoked or is invalid: back to the login screen.
    func signOut() {
        Keychain.set("token", nil)
        token = nil
    }

    private static func randomString() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64url(Data(bytes))
    }

    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
