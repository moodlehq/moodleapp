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

import { CoreSiteError } from '@classes/errors/siteerror';
import { CoreUserAuthenticatedSupportConfig } from '@features/user/classes/support/authenticated-support-config';
import { CoreUserNullSupportConfig } from '@features/user/classes/support/null-support-config';
import { CoreSites } from '@services/sites';
import { Translate } from '@singletons';
import { CoreEvents } from '@static/events';
import { CoreAlerts } from '@services/overlays/alerts';
import { IAB_SSO_DEEP_LINK_PREVENTED_EVENT } from '@services/native/opener';

/**
 * Prepare InAppBrowser event listeners for handling SSO deep links prevented.
 */
export default function(): void {
    // Check SSO deep links prevented in any InAppBrowser.
    CoreEvents.on(IAB_SSO_DEEP_LINK_PREVENTED_EVENT, async (eventData) => {
        CoreAlerts.showError(new CoreSiteError({
            supportConfig: CoreSites.getCurrentSite()
                ? CoreUserAuthenticatedSupportConfig.forCurrentSite()
                : new CoreUserNullSupportConfig(),
            message: Translate.instant('core.errorurlschemeinvalidscheme', { $a: eventData.urlScheme }),
        }));
    });
}
