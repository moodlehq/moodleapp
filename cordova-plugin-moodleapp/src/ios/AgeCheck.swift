// (C) Copyright 2015 Moodle Pty Ltd.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import Cordova
import UIKit

#if canImport(DeclaredAgeRange)
import DeclaredAgeRange
#endif

/// Gets the age range of the user using the Declared Age Range API.
/// https://developer.apple.com/documentation/declaredagerange
///
/// IMPORTANT: Never log or return the raw values received from the API. Only return the derived values.
@objc(AgeCheck)
class AgeCheck: CDVPlugin {

    /// Age gates to request. They match the bands returned by Play Age Signals (0-12, 13-15, 16-17, 18+).
    private static let ageGates = (13, 16, 18)

    @objc(getAgeRange:)
    func getAgeRange(command: CDVInvokedUrlCommand) {
        let callbackId = command.callbackId ?? ""

        #if canImport(DeclaredAgeRange)
        guard #available(iOS 26.2, *) else {
            sendResult(callbackId: callbackId, regulated: false, status: "unavailable")
            return
        }

        Task { @MainActor in
            do {
                // Only request the age range if the user is in a region with age restrictions, to avoid prompting
                // the user in other regions.
                guard try await AgeRangeService.shared.isEligibleForAgeFeatures else {
                    self.sendResult(callbackId: callbackId, regulated: false, status: "unavailable")
                    return
                }

                guard let viewController = self.viewController else {
                    self.sendError(callbackId: callbackId, code: "NO_VIEW_CONTROLLER")
                    return
                }

                let response = try await AgeRangeService.shared.requestAgeRange(
                    ageGates: AgeCheck.ageGates.0,
                    AgeCheck.ageGates.1,
                    AgeCheck.ageGates.2,
                    in: viewController
                )

                switch response {
                case .sharing(let range):
                    if range.lowerBound == nil && range.upperBound == nil {
                        self.sendResult(callbackId: callbackId, regulated: true, status: "not_shared")
                    } else {
                        self.sendResult(
                            callbackId: callbackId,
                            regulated: true,
                            status: "shared",
                            ageLower: range.lowerBound ?? 0,
                            ageUpper: range.upperBound
                        )
                    }
                case .declinedSharing:
                    // This should not happen in regions where age regulation is mandatory.
                    self.sendResult(callbackId: callbackId, regulated: true, status: "not_shared")
                @unknown default:
                    self.sendError(callbackId: callbackId, code: "UNKNOWN")
                }
            } catch let error as AgeRangeService.Error {
                self.sendError(callbackId: callbackId, code: self.getErrorCode(error))
            } catch {
                self.sendError(callbackId: callbackId, code: "UNKNOWN")
            }
        }
        #else
        // Built with an SDK that doesn't include the API.
        sendResult(callbackId: callbackId, regulated: false, status: "unavailable")
        #endif
    }

    #if canImport(DeclaredAgeRange)
    @available(iOS 26.0, *)
    private func getErrorCode(_ error: AgeRangeService.Error) -> String {
        switch error {
        case .notAvailable:
            return "NOT_AVAILABLE"
        case .invalidRequest:
            return "INVALID_REQUEST"
        @unknown default:
            let errorValue = String(describing: error)
            if errorValue == "invalidAccount" {
                return "INVALID_ACCOUNT"
            }
            if errorValue == "declinedOnboarding" {
                return "DECLINED_ONBOARDING"
            }
            if errorValue == "network" {
                return "NETWORK"
            }

            return "UNKNOWN"
        }
    }
    #endif

    private func sendResult(
        callbackId: String,
        regulated: Bool,
        status: String,
        ageLower: Int? = nil,
        ageUpper: Int? = nil
    ) {
        let result: [String: Any] = [
            "regulated": regulated,
            "status": status,
            "ageLower": ageLower ?? NSNull(),
            "ageUpper": ageUpper ?? NSNull(),
        ]

        let pluginResult = CDVPluginResult(status: .ok, messageAs: result)
        self.commandDelegate.send(pluginResult, callbackId: callbackId)
    }

    /// Only the error code is sent.
    private func sendError(callbackId: String, code: String) {
        let pluginResult = CDVPluginResult(status: .error, messageAs: ["code": code])
        self.commandDelegate.send(pluginResult, callbackId: callbackId)
    }

}
