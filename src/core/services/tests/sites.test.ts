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

import { CoreEvents } from '@static/events';
import { CoreLang, CoreLangProvider } from '@services/lang';

import { mock, mockSingleton } from '@/testing/utils';
import { CoreSites } from '@services/sites';
import { Http, Translate } from '@singletons';
import { of } from 'rxjs';
import { CoreSite } from '@classes/sites/site';
import { CoreAuthenticatedSite } from '@classes/sites/authenticated-site';
import { CoreSitesFactory } from '@services/sites-factory';
import { CoreLoginError } from '@classes/errors/loginerror';
import { MOODLE_RELEASES, MINIMUM_MOODLE_VERSION } from '@/core/constants';
import { CoreHTMLClasses } from '@static/html-classes';
import { CoreWait } from '@static/wait';
import { CoreAgeCheck, CoreAgeCheckResult } from '@services/age-check';
import { CoreAlerts } from '@services/overlays/alerts';
import { CoreSilentError } from '@classes/errors/silenterror';
import {
    CoreSiteAgeAccessResult,
    CoreSiteAgeRestrictionState,
    CoreSiteInfoResponse,
    CoreSitePublicConfigResponse,
} from '@classes/sites/unauthenticated-site';
import { CoreOpener } from '@static/opener';
import { CorePlatform } from '@services/platform';
import { CoreNetwork } from '@services/network';
import { CoreNative, CoreNativeService } from '@features/native/services/native';

describe('CoreSitesProvider', () => {

    let langProvider: CoreLangProvider;
    beforeEach(() => {
        langProvider = mockSingleton(CoreLang, ['clearCustomStrings']);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        mockSingleton(Http, { get: () => of(null as any) });
    });

    it('cleans up on logout', async () => {
        CoreSites.initialize();
        CoreEvents.trigger(CoreEvents.LOGOUT);

        expect(langProvider.clearCustomStrings).toHaveBeenCalled();
    });

    it('adds ionic platform and theme classes', async () => {
        const siteUrl = 'https://campus.example.edu';
        const themeName = 'mytheme';
        const themeName2 = 'anothertheme';

        CoreHTMLClasses.initialize();
        CoreSites.initialize();

        expect(document.documentElement.classList.contains('ionic8')).toBe(true);

        const site = mock(new CoreSite('42', siteUrl, 'token', { info: {
                sitename: 'Example Campus',
                username: 'admin',
                firstname: 'Admin',
                lastname: 'User',
                fullname: 'Admin User',
                lang: 'en',
                userid: 1,
                siteurl: siteUrl,
                userpictureurl: '',
                theme: themeName,
                functions: [],
        } }));

        mockSingleton(CoreSites, {
            getSite: () => Promise.resolve(site),
            getCurrentSiteId: () => '42',
        });

        CoreEvents.trigger(CoreEvents.LOGIN, { siteId: '42' }, '42');
        // Wait the event to be processed.
        await CoreWait.nextTick();

        expect(document.documentElement.classList.contains(`theme-site-${themeName}`)).toBe(true);
        expect(document.documentElement.classList.contains(`theme-site-${themeName2}`)).toBe(false);

        if (site.infos) {
            site.infos.theme = themeName2;
        }

        CoreEvents.trigger(CoreEvents.SITE_UPDATED, site.infos , '42');

        // Wait the event to be processed.
        await CoreWait.nextTick();

        expect(document.documentElement.classList.contains(`theme-site-${themeName2}`)).toBe(true);
        expect(document.documentElement.classList.contains(`theme-site-${themeName}`)).toBe(false);

        CoreEvents.trigger(CoreEvents.LOGOUT);

        expect(document.documentElement.classList.contains(`theme-site-${themeName}`)).toBe(false);
        expect(document.documentElement.classList.contains(`theme-site-${themeName2}`)).toBe(false);

        CoreEvents.trigger(CoreEvents.SITE_ADDED, site.infos , '42');

        // Wait the event to be processed.
        await CoreWait.nextTick();

        expect(document.documentElement.classList.contains(`theme-site-${themeName2}`)).toBe(true);
        expect(document.documentElement.classList.contains(`theme-site-${themeName}`)).toBe(false);
    });

    describe('age restrictions', () => {

        const siteUrl = 'https://campus.example.edu';
        const config = { wwwroot: siteUrl, httpswwwroot: siteUrl } as CoreSitePublicConfigResponse;
        const ageRestrictedMessage = () => Translate.instant('core.login.agerestricted');
        const ageVerificationRequiredMessage = () => Translate.instant('core.login.ageverificationrequired');
        let showAlert: jest.Mock;
        let confirmAlert: jest.Mock;
        let openInBrowser: jest.Mock;

        const mockAgeCheck = (result: CoreAgeCheckResult) => {
            mockSingleton(CoreAgeCheck, { getResult: () => Promise.resolve(result) });
        };

        const mockStoredSite = (
            access: CoreSiteAgeAccessResult,
            loggedOut = false,
            restrictionState = CoreSiteAgeRestrictionState.RESTRICTED,
        ) => {
            const site = mock(new CoreSite('42', siteUrl, 'token'), {
                isAccessAllowedByAge: () => Promise.resolve(access),
                getAgeRestrictionState: () => Promise.resolve(restrictionState),
            });
            site.setLoggedOut(loggedOut);

            return site;
        };

        beforeEach(() => {
            showAlert = jest.fn().mockResolvedValue({ onWillDismiss: () => Promise.resolve() });
            confirmAlert = jest.fn().mockResolvedValue(undefined);
            openInBrowser = jest.fn();
            mockSingleton(CoreAlerts, { show: showAlert, confirm: confirmAlert });
            jest.spyOn(CoreOpener, 'openInBrowser').mockImplementation(openInBrowser);
        });

        it('allows access if the user is not in a region with age restrictions', async () => {
            mockAgeCheck({ regulated: false });
            const site = mockStoredSite({ allowed: true });

            await expect(CoreSites.checkApplication(config, site)).resolves.toBeUndefined();
            expect(showAlert).not.toHaveBeenCalled();
        });

        it('allows access without requesting age if the site allows all ages', async () => {
            const getResult = jest.fn();
            mockSingleton(CoreAgeCheck, { getResult });
            const site = mockStoredSite({ allowed: true }, false, CoreSiteAgeRestrictionState.UNRESTRICTED);

            await expect(CoreSites.checkApplication(config, site)).resolves.toBeUndefined();
            expect(getResult).not.toHaveBeenCalled();
            expect(site.isAccessAllowedByAge).not.toHaveBeenCalled();
        });

        it('allows access if the user is in a region with age restrictions but the age is unknown', async () => {
            mockAgeCheck({ regulated: true });

            await expect(CoreSites.checkApplication(config, null)).resolves.toBeUndefined();
            expect(showAlert).not.toHaveBeenCalled();
        });

        it('blocks access and offers opening Google Play if verification is required', async () => {
            mockAgeCheck({ regulated: true, verificationRequired: true });
            mockSingleton(CoreSites, { isCurrentSite: () => true });

            await expect(CoreSites.checkApplication(config, null)).rejects.toBeInstanceOf(CoreSilentError);

            expect(confirmAlert).toHaveBeenCalledWith(ageVerificationRequiredMessage(), {
                okText: Translate.instant('core.opengoogleplay'),
            });
            expect(openInBrowser).toHaveBeenCalledWith('https://play.google.com/store/account', { showBrowserWarning: false });
            expect(showAlert).not.toHaveBeenCalled();
        });

        it('doesn\'t allow access by default if the age is known', async () => {
            mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });

            await expect(CoreSites.checkApplication(config, null)).rejects.toBeInstanceOf(CoreSilentError);
            expect(showAlert).toHaveBeenCalledWith({
                header: Translate.instant('core.login.agerestrictedtitle'),
                message: ageRestrictedMessage(),
            });
        });

        it('allows access if the site allows it', async () => {
            mockAgeCheck({ regulated: true, ageRange: { lower: 16, upper: 17 } });
            const site = mockStoredSite({ allowed: true });

            await expect(CoreSites.checkApplication(config, site)).resolves.toBeUndefined();
            expect(site.isAccessAllowedByAge).toHaveBeenCalledWith({
                regulated: true,
                ageRange: { lower: 16, upper: 17 },
            }, config);
        });

        it('blocks the site and displays the site message if the site doesn\'t allow access', async () => {
            mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });
            const site = mockStoredSite({
                allowed: false,
                message: 'Contact <b>support</b> at https://campus.example.edu/help or admin@example.edu',
            });
            const setSiteLoggedOut = jest.fn().mockResolvedValue(undefined);
            const logout = jest.fn().mockResolvedValue(undefined);
            const blockedListener = jest.fn();
            mockSingleton(CoreSites, { setSiteLoggedOut, logout, isCurrentSite: () => true });
            CoreEvents.on(CoreEvents.SITE_BLOCKED_BY_AGE, blockedListener);

            await expect(CoreSites.checkApplication(config, site)).rejects.toBeInstanceOf(CoreSilentError);

            expect(showAlert).toHaveBeenCalledWith({
                header: Translate.instant('core.login.agerestrictedtitle'),
                message: `${ageRestrictedMessage()}<br><br>Contact &lt;b&gt;support&lt;/b&gt; at ` +
                    '<a href="https://campus.example.edu/help">https://campus.example.edu/help</a> or ' +
                    '<a href="mailto:admin@example.edu">admin@example.edu</a>',
            });
            expect(blockedListener).toHaveBeenCalledWith(site);
            expect(logout).toHaveBeenCalledWith({ forceLogout: true });
            expect(setSiteLoggedOut).not.toHaveBeenCalled();
        });

        it('blocks silently sites in background that the user isn\'t using', async () => {
            mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });
            const site = mockStoredSite({ allowed: false });
            const setSiteLoggedOut = jest.fn().mockResolvedValue(undefined);
            const blockedListener = jest.fn();
            mockSingleton(CoreSites, { setSiteLoggedOut, isCurrentSite: () => false });
            CoreEvents.on(CoreEvents.SITE_BLOCKED_BY_AGE, blockedListener);

            await expect(CoreSites.checkApplication(config, site)).rejects.toBeInstanceOf(CoreSilentError);

            expect(showAlert).not.toHaveBeenCalled();
            expect(blockedListener).toHaveBeenCalledWith(site);
            expect(setSiteLoggedOut).toHaveBeenCalledWith('42');
        });

        it('blocks silently and notifies listeners if a logged out site is not the current site', async () => {
            mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });
            const site = mockStoredSite({ allowed: false }, true);
            const setSiteLoggedOut = jest.fn().mockResolvedValue(undefined);
            const blockedListener = jest.fn();
            mockSingleton(CoreSites, { setSiteLoggedOut, isCurrentSite: () => false });
            CoreEvents.on(CoreEvents.SITE_BLOCKED_BY_AGE, blockedListener);

            await expect(CoreSites.checkApplication(config, site)).rejects.toBeInstanceOf(CoreSilentError);

            expect(showAlert).not.toHaveBeenCalled();
            expect(blockedListener).toHaveBeenCalledWith(site);
        });

        describe('new sites', () => {

            const siteInfo = {
                sitename: 'Example Campus',
                username: 'admin',
                version: String(MOODLE_RELEASES[MINIMUM_MOODLE_VERSION]),
                release: MINIMUM_MOODLE_VERSION,
                siteurl: siteUrl,
                functions: [],
            } as unknown as CoreSiteInfoResponse;

            beforeEach(() => {
                const authSite = mock(new CoreAuthenticatedSite(siteUrl, 'token'), {
                    fetchSiteInfo: () => Promise.resolve(siteInfo),
                });
                mockSingleton(CoreSitesFactory, { makeAuthenticatedSite: () => authSite });
            });

            it('doesn\'t allow connecting to a site if the age doesn\'t allow it', async () => {
                mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });
                mockSingleton(CoreSites, { getSite: () => Promise.reject(new Error('Site not found')) });

                const error = await CoreSites.newSite(siteUrl, 'token').catch(error => error);

                expect(error).toBeInstanceOf(CoreLoginError);
                expect(error.message).toBe(ageRestrictedMessage());
                expect(error.loggedOut).toBe(false);
            });

            it('returns Google Play action when verification is required on new site login', async () => {
                mockAgeCheck({ regulated: true, verificationRequired: true });
                mockSingleton(CoreSites, { getSite: () => Promise.reject(new Error('Site not found')) });

                const error = await CoreSites.newSite(siteUrl, 'token').catch(error => error);

                expect(error).toBeInstanceOf(CoreLoginError);
                expect(error.message).toBe(ageVerificationRequiredMessage());
                expect(error.buttons).toHaveLength(2);
                expect(error.buttons?.[1]?.text).toBe(Translate.instant('core.opengoogleplay'));
            });

            it('blocks an already stored site if the age doesn\'t allow connecting to it', async () => {
                mockAgeCheck({ regulated: true, ageRange: { lower: 13, upper: 15 } });
                const site = mockStoredSite({ allowed: true });
                const setSiteLoggedOut = jest.fn().mockResolvedValue(undefined);
                mockSingleton(CoreSites, { getSite: () => Promise.resolve(site), setSiteLoggedOut, isCurrentSite: () => false });

                const error = await CoreSites.newSite(siteUrl, 'token').catch(error => error);

                expect(error).toBeInstanceOf(CoreLoginError);
                expect(error.loggedOut).toBe(true);
                expect(setSiteLoggedOut).toHaveBeenCalledWith('42');
            });

        });

    });

    describe('local network permission', () => {

        const mockPlugin = (options: { status?: string; isLocalHost?: boolean; requestResult?: string } = {}) => {
            const switchToSettings = jest.fn();
            const isLocalNetworkHost = jest.fn().mockResolvedValue(options.isLocalHost ?? false);
            const requestLocalNetworkAuthorization = jest.fn().mockResolvedValue(options.requestResult ?? 'DENIED_ONCE');

            mockSingleton(CorePlatform, { isAndroid: () => true });
            mockSingleton(CoreNetwork, { isOnline: () => true });
            mockSingleton(CoreSitesFactory, { makeUnauthenticatedSite: () => { throw new Error('Stop'); } });
            mockSingleton(CoreNative, {
                plugin: () => ({
                    getInstance: () => Promise.resolve({
                        permissionStatus: { granted: 'authorized' },
                        getLocalNetworkAuthorizationStatus: () => Promise.resolve(options.status ?? 'not_determined'),
                        isLocalNetworkHost,
                        requestLocalNetworkAuthorization,
                    }),
                    switchToSettings,
                }),
            } as unknown as Partial<CoreNativeService>);

            return { switchToSettings, isLocalNetworkHost, requestLocalNetworkAuthorization };
        };

        it('rejects checkSite with an "Open settings" action if the permission is denied', async () => {
            const { switchToSettings, isLocalNetworkHost } = mockPlugin();

            const error = await CoreSites.checkSite('http://192.168.0.16/moodle').catch(error => error);

            expect(error).toBeInstanceOf(CoreLoginError);
            expect(error.critical).toBe(true);
            expect(error.buttons).toHaveLength(2);
            expect(error.buttons?.[1]?.text).toBe(Translate.instant('core.opensettings'));
            expect(isLocalNetworkHost).not.toHaveBeenCalled(); // The IP is enough to know it's local.

            error.buttons?.[1]?.handler?.(undefined);

            expect(switchToSettings).toHaveBeenCalled();
        });

        it('requests the permission if a domain name resolves to a local address', async () => {
            const { isLocalNetworkHost, requestLocalNetworkAuthorization } = mockPlugin({ isLocalHost: true });

            const error = await CoreSites.checkSite('https://moodle.school.example').catch(error => error);

            expect(isLocalNetworkHost).toHaveBeenCalledWith('moodle.school.example');
            expect(requestLocalNetworkAuthorization).toHaveBeenCalled();
            expect(error).toBeInstanceOf(CoreLoginError);
            expect(error.critical).toBe(true);
        });

        it('doesn\'t request the permission if a domain name resolves to a public address', async () => {
            const { requestLocalNetworkAuthorization } = mockPlugin({ isLocalHost: false });

            const error = await CoreSites.checkSite('https://moodle.school.example').catch(error => error);

            expect(requestLocalNetworkAuthorization).not.toHaveBeenCalled();
            expect(error.critical).not.toBe(true); // It continued with the site check.
        });

        it('doesn\'t resolve the host for public IP addresses', async () => {
            const { isLocalNetworkHost, requestLocalNetworkAuthorization } = mockPlugin();

            const error = await CoreSites.checkSite('https://8.8.8.8').catch(error => error);

            expect(isLocalNetworkHost).not.toHaveBeenCalled();
            expect(requestLocalNetworkAuthorization).not.toHaveBeenCalled();
            expect(error.critical).not.toBe(true); // It continued with the site check.
        });

        it('doesn\'t resolve the host if the permission is already granted', async () => {
            const { isLocalNetworkHost, requestLocalNetworkAuthorization } = mockPlugin({ status: 'authorized' });

            await CoreSites.checkSite('https://moodle.school.example').catch(error => error);

            expect(isLocalNetworkHost).not.toHaveBeenCalled();
            expect(requestLocalNetworkAuthorization).not.toHaveBeenCalled();
        });

    });

});
