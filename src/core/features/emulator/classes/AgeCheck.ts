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

import { AgeCheck, AgeCheckResult } from 'cordova-plugin-moodleapp';

/**
 * Mock for AgeCheck plugin. It always returns that the user isn't in a region with age restrictions.
 */
export class AgeCheckMock implements AgeCheck {

    /**
     * Get the age range of the user.
     *
     * @returns Age range information.
     */
    async getAgeRange(): Promise<AgeCheckResult> {
        return { regulated: false, status: 'unavailable', ageLower: null, ageUpper: null };
    }

}
