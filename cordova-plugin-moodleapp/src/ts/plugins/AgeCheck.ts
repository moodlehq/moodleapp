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

/**
 * Allows retrieving the age range of the user from the OS using the Play Age Signals API (Android) and
 * the Declared Age Range API (iOS).
 *
 * The native code only returns derived values, never the raw response of the OS API. These values must never be
 * logged or sent anywhere.
 */
export class AgeCheck {

    /**
     * Get the age range of the user.
     *
     * The native code first checks if the user is in a region with age restrictions. The age range is only requested
     * if that's the case, otherwise it returns { regulated: false }.
     *
     * Errors are rejected with an object containing a code ({ code: string }).
     *
     * @returns Age range information.
     */
    async getAgeRange(): Promise<AgeCheckResult> {
        return new Promise((resolve, reject) => {
            cordova.exec(resolve, reject, 'AgeCheck', 'getAgeRange', []);
        });
    }

}

export type AgeCheckStatus =
    'shared' | // Age range shared. ageLower and ageUpper contain the range.
    'not_shared' | // The user (or parent) didn't share the age range. Should not happen if age regulation is mandatory.
    'verification_required' | // Android only. The user needs to resolve their age in the Play Store.
    'unavailable'; // Not regulated or the OS doesn't support the API (e.g. iOS older than 26.2).

export type AgeCheckResult = {
    regulated: boolean; // Whether the user is in a region with age restrictions.
    status: AgeCheckStatus;
    ageLower: number | null; // Inclusive lower bound of the age range. Only if status is "shared".
    ageUpper: number | null; // Inclusive upper bound of the age range. Null for the highest band (e.g. 18+).
};

export type AgeCheckError = {
    code: string;
};
