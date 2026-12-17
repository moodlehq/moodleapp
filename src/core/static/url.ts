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

import { CoreSite } from '@classes/sites/site';
import { CorePath } from './path';
import { CoreText } from './text';

import { CorePlatform } from '@services/platform';
import { CoreConstants, CoreTimeConstants } from '../constants';
import { CoreMedia } from './media';
import { CoreLang, CoreLangFormat } from '@services/lang';
import { DomSanitizer } from '@singletons';
import { SafeUrl } from '@angular/platform-browser';

/**
 * Parts contained within a url.
 */
interface UrlParts {

    /**
     * Url protocol.
     */
    protocol?: string;

    /**
     * Url domain.
     */
    domain?: string;

    /**
     * Url port.
     */
    port?: string;

    /**
     * Url credentials: username and password (if any).
     */
    credentials?: string;

    /**
     * Url's username.
     */
    username?: string;

    /**
     * Url's password.
     */
    password?: string;

    /**
     * Url path.
     */
    path?: string;

    /**
     * Url query.
     */
    query?: string;

    /**
     * Url fragment.
     */
    fragment?: string;

}

export const enum CoreUrlPartNames {
    Protocol = 'protocol',
    WWWInDomain = 'www', // Will remove starting www from domain.
    Query = 'query',
    Fragment = 'fragment',
}

export const enum CoreUrlLocalNetworkStatus {
    Local = 'local',
    NonLocal = 'non-local',
    Unknown = 'unknown',
}

/**
 * Static class with helper functions for urls.
 */
export class CoreUrl {

    // Avoid creating instances.
    private constructor() {
        // Nothing to do.
    }

    /**
     * Given an address as a string, return a URL to open the address in maps.
     *
     * @param address The address.
     * @returns URL to view the address.
     * @deprecated since 5.0. Use buildMapsURL instead, and use DomSanitizer.bypassSecurityTrustUrl to sanitize the URL if needed.
     */
    static buildAddressURL(address: string): SafeUrl {
        return DomSanitizer.bypassSecurityTrustUrl(CoreUrl.buildMapsURL({ query: address }));
    }

    /**
     * Return a URL to open a maps app/web, optionally with an address.
     *
     * @param options Options.
     * @returns URL.
     */
    static buildMapsURL(options: CoreUrlMapsUrlOptions = {}): string {
        if (options.coordinates && (options.coordinates.latitude !== undefined || options.coordinates.longitude !== undefined)) {
            const latFixed = options.coordinates.latitude !== undefined ? options.coordinates.latitude.toFixed(6) : '0.0000';
            const longFixed = options.coordinates.longitude !== undefined ? options.coordinates.longitude.toFixed(6) : '0.0000';

            if (CorePlatform.isAndroid()) {
                return `geo:${latFixed},${longFixed}`;
            } else if (CorePlatform.isIOS()) {
                return `https://maps.apple.com/?ll=${latFixed},${longFixed}&near=${latFixed},${longFixed}`;
            }

            return `http://maps.google.com?q=${latFixed},${longFixed}`;
        }

        if (options.query) {
            const parsedUrl = CoreUrl.parse(options.query);
            if (parsedUrl?.protocol) {
                // The query is a URL, don't convert it to a maps URL.
                return options.query;
            }

            const encodedQuery = encodeURIComponent(options.query ?? '');
            if (CorePlatform.isAndroid()) {
                return `geo:0,0?q=${encodedQuery}`;
            } else if (CorePlatform.isIOS()) {
                return `http://maps.apple.com?q=${encodedQuery}`;
            }

            return `http://maps.google.com?q=${encodedQuery}`;
        }

        // Return the maps URL with no specific location.
        if (CorePlatform.isAndroid()) {
            return 'geo:';
        } else if (CorePlatform.isIOS()) {
            return 'http://maps.apple.com?q';
        }

        return 'http://maps.google.com';
    }

    /**
     * Parse parts of a url, using an implicit protocol if it is missing from the url.
     *
     * @param url Url.
     * @returns Url parts.
     */
    static parse(url: string): UrlParts | null {
        url = url.trim();
        // Parse url with regular expression taken from RFC 3986: https://tools.ietf.org/html/rfc3986#appendix-B.
        const match = url.match(/^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?/);

        if (!match) {
            return null;
        }

        const host = match[4] || '';

        // Get the credentials and the port from the host.
        const [domainAndPort, credentials]: string[] = host.split('@').reverse();
        const [rawDomain, port] = CoreUrl.splitDomainAndPort(domainAndPort);
        const domain = CoreUrl.normalizeDomain(rawDomain, match[2]);
        const [username, password]: string[] = credentials ? credentials.split(':') : [];

        // Prepare parts replacing empty strings with undefined.
        return {
            protocol: match[2] || undefined,
            domain: domain || undefined,
            port: port || undefined,
            credentials: credentials || undefined,
            username: username || undefined,
            password: password || undefined,
            path: match[5] || undefined,
            query: match[7] || undefined,
            fragment: match[9] || undefined,
        };
    }

    /**
     * Split the host of a URL into domain and port. IPv6 addresses are enclosed in brackets (e.g. [fd00::1]:8080),
     * the brackets are kept in the domain so the URL can be assembled again.
     *
     * @param host Host, without credentials.
     * @returns Domain and port.
     */
    protected static splitDomainAndPort(host: string): [string | undefined, string | undefined] {
        const ipv6Match = host.match(/^(\[[^\]]*\])(?::(.*))?$/);
        if (ipv6Match) {
            return [ipv6Match[1], ipv6Match[2]];
        }

        const [domain, port] = host.split(':');

        return [domain, port];
    }

    /**
     * Normalize a domain when possible.
     * Numeric IPv4-style hostnames can use non-decimal forms (e.g. leading-zero octal), so canonicalize them to
     * dotted decimal to avoid wrong local/public classification.
     *
     * @param domain Domain.
     * @param protocol URL protocol.
     * @returns Normalized domain.
     */
    protected static normalizeDomain(domain: string | undefined, protocol?: string): string | undefined {
        if (!domain || domain.startsWith('[')) {
            return domain;
        }

        if (!/^(?:\d+|0x[\da-f]+)(?:\.(?:\d+|0x[\da-f]+)){0,3}$/i.test(domain)) {
            // Not a numeric IPv4-style hostname, return as is.
            return domain;
        }

        const normalizedProtocol = protocol?.toLowerCase();
        const scheme = normalizedProtocol && ['http', 'https', 'ftp', 'ws', 'wss'].includes(normalizedProtocol)
            ? normalizedProtocol
            : 'http';

        try {
            return new URL(`${scheme}://${domain}`).hostname;
        } catch {
            return domain;
        }
    }

    /**
     * Given some parts of a URL, returns the URL as a string.
     *
     * @param parts Parts.
     * @returns Assembled URL.
     */
    static assemble(parts: UrlParts): string {
        const protocol = parts.protocol;
        const credentials = parts.credentials ||
            (parts.password ? `${parts.username}:${parts.password}` : parts.username);

        return (protocol ? `${protocol}://` : '') +
            (credentials ? `${credentials}@` : '') +
            (parts.domain ?? '') +
            (parts.port ? `:${parts.port}` : '') +
            (parts.path ?? '') +
            (parts.query ? `?${parts.query}` : '') +
            (parts.fragment ? `#${parts.fragment}` : '');
    }

    /**
     * Guess the Moodle domain from a site url.
     *
     * @param url Site url.
     * @returns Guessed Moodle domain.
     */
    static guessMoodleDomain(url: string): string | null {
        // Add protocol if it was missing. Moodle can only be served through http or https, so this is a fair assumption to make.
        if (!url.match(/^https?:\/\//)) {
            url = `https://${url}`;
        }

        // Match using common suffixes.
        const knownSuffixes = [
            '/my/?',
            '/\\?redirect=0',
            '/index\\.php',
            '/course/view\\.php',
            '\\/login/index\\.php',
            '/mod/page/view\\.php',
        ];
        const match = url.match(new RegExp(`^https?://(.*?)(${knownSuffixes.join('|')})`));

        if (match) {
            return match[1];
        }

        // If nothing else worked, parse the domain.
        const urlParts = CoreUrl.parse(url);

        return urlParts?.domain ? urlParts.domain : null;
    }

    /**
     * Returns the pattern to check if the URL is a valid Moodle Url.
     *
     * @returns Desired RegExp.
     */
    static getValidMoodleUrlPattern(): RegExp {
        // Regular expression based on RFC 3986: https://tools.ietf.org/html/rfc3986#appendix-B.
        // Improved to not admit spaces.
        return new RegExp(/^(([^:/?# ]+):)?(\/\/([^/?# ]*))?([^?# ]*)(\?([^#]*))?(#(.*))?$/);
    }

    /**
     * Check if the given url is valid for the app to connect.
     *
     * @param url Url to check.
     * @returns True if valid, false otherwise.
     */
    static isValidMoodleUrl(url: string): boolean {
        const patt = CoreUrl.getValidMoodleUrlPattern();

        return patt.test(url.trim());
    }

    /**
     * Check if two URLs have the same domain and path.
     *
     * @param urlA First URL.
     * @param urlB Second URL.
     * @returns Whether they have same domain and path.
     */
    static sameDomainAndPath(urlA: string, urlB: string): boolean {
        // Add protocol if missing, the parse function requires it.
        if (!urlA.match(/^[^/:.?]*:\/\//)) {
            urlA = `https://${urlA}`;
        }
        if (!urlB.match(/^[^/:.?]*:\/\//)) {
            urlB = `https://${urlB}`;
        }

        const partsA = CoreUrl.parse(urlA);
        const partsB = CoreUrl.parse(urlB);

        partsA && Object.entries(partsA).forEach(([part, value]) => partsA[part] = value?.toLowerCase());
        partsB && Object.entries(partsB).forEach(([part, value]) => partsB[part] = value?.toLowerCase());

        return partsA?.domain === partsB?.domain
            && CoreText.removeEndingSlash(partsA?.path) === CoreText.removeEndingSlash(partsB?.path);
    }

    /**
     * Get the anchor of a URL. If there's more than one they'll all be returned, separated by #.
     * E.g. myurl.com#foo=1#bar=2 will return #foo=1#bar=2.
     *
     * @param url URL.
     * @returns Anchor, undefined if no anchor.
     */
    static getUrlAnchor(url: string): string | undefined {
        const urlParts = CoreUrl.parse(url);

        return urlParts?.fragment ? `#${urlParts.fragment}` : undefined;
    }

    /**
     * Given a URL, add a protocol to it if it starts with // (protocol-relative URL).
     * The protocol is taken from the base URL if provided, otherwise defaults to https.
     *
     * @param url The URL to resolve.
     * @param baseUrl Optional base URL to extract the protocol from.
     * @returns URL with protocol.
     */
    static resolveProtocolRelativeUrl(url: string, baseUrl?: string): string {
        if (!url.startsWith('//')) {
            return url;
        }

        const protocol = (baseUrl && CoreUrl.parse(baseUrl)?.protocol) || 'https';

        return `${protocol}:${url}`;
    }

    /**
     * Convert a URL to an absolute URL (if it isn't already).
     *
     * @param parentUrl The parent URL.
     * @param url The url to convert.
     * @returns Absolute URL.
     */
    static toAbsoluteURL(parentUrl: string, url: string): string {
        const parsedUrl = CoreUrl.parse(url);

        if (parsedUrl?.protocol) {
            return url; // Already absolute URL.
        }

        const parsedParentUrl = CoreUrl.parse(parentUrl);

        if (url.startsWith('//')) {
            // It only lacks the protocol, add it.
            return `${parsedParentUrl?.protocol || 'https'  }:${url}`;
        }

        // The URL should be added after the domain (if starts with /) or after the parent path.
        const treatedParentUrl = CoreUrl.assemble({
            protocol: parsedParentUrl?.protocol || 'https',
            domain: parsedParentUrl?.domain,
            port: parsedParentUrl?.port,
            credentials: parsedParentUrl?.credentials,
            path: url.startsWith('/') ? undefined : parsedParentUrl?.path,
        });

        return CorePath.concatenatePaths(treatedParentUrl, url);
    }

    /**
     * Convert a URL to a relative URL (if it isn't already). It will be relative to the parentUrl's path.
     * E.g. parentUrl is https://mysite.com/foo and url is https://mysite.com/foo/bar/img.png, the result will be bar/img.png.
     *
     * @param parentUrl The parent URL.
     * @param url The url to convert.
     * @returns Relative URL.
     */
    static toRelativeURL(parentUrl: string, url: string): string {
        const parentUrlParts = CoreUrl.parse(parentUrl);

        // Remove the protocol, query and fragment if any.
        parentUrl = CoreUrl.removeUrlParts(
            parentUrl,
            [CoreUrlPartNames.Protocol, CoreUrlPartNames.Query, CoreUrlPartNames.Fragment],
        );

        if (url.includes(parentUrl)) {
            return CoreText.removeStartingSlash(CoreUrl.removeUrlParts(url, CoreUrlPartNames.Protocol).replace(parentUrl, ''));
        }

        if (!url.startsWith('/')) {
            // URL doesn't include parent URL and it's not relative to the base domain. Assume it's relative to the path already.
            return url;
        }

        // Remove the parent path from the URL if found.
        if (!parentUrlParts?.path) {
            return url;
        }

        const treatedUrl = url.replace(new RegExp(`^${CoreText.escapeForRegex(parentUrlParts.path)}`, 'i'), '');

        return treatedUrl !== url ? CoreText.removeStartingSlash(treatedUrl) : url;
    }

    /**
     * Returns if URL is a Vimeo video URL.
     *
     * @param url URL.
     * @returns Whether is a Vimeo video URL.
     */
    static isVimeoVideoUrl(url: string): boolean {
        return !!url.match(/https?:\/\/player\.vimeo\.com\/video\/[0-9]+/);
    }

    /**
     * Check if a URL is a YouTube URL.
     *
     * @param url The URL to test.
     * @returns Whether the URL is a YouTube URL.
     */
    static isYoutubeURL(url: string): boolean {
        return url.match(/^(https?:\/\/|\/\/)?([^/]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|y2u.be)(\/.*)?$/i) !== null;
    }

    /**
     * Get the URL to use to play a Vimeo video if the URL supplied is a Vimeo video URL.
     * If it's a Vimeo video, the app will use the site's wsplayer script instead to make restricted videos work.
     *
     * @param url URL to treat.
     * @param site Site that contains the URL.
     * @returns URL, undefined if not a Vimeo video.
     */
    static getVimeoPlayerUrl(
        url: string,
        site: CoreSite,
    ): string | undefined {
        const matches = url.match(/https?:\/\/player\.vimeo\.com\/video\/([0-9]+)([?&]+h=([a-zA-Z0-9]*))?/);
        if (!matches || !matches[1]) {
            // Not a Vimeo video.
            return;
        }

        let newUrl = `${CorePath.concatenatePaths(site.getURL(), '/media/player/vimeo/wsplayer.php?video=') +
            matches[1]  }&token=${site.getToken()}`;

        let privacyHash: string | undefined | null = matches[3];
        if (!privacyHash) {
            // No privacy hash using the new format. Check the legacy format.
            const matches = url.match(/https?:\/\/player\.vimeo\.com\/video\/([0-9]+)(\/([a-zA-Z0-9]+))?/);
            privacyHash = matches && matches[3];
        }

        if (privacyHash) {
            newUrl += `&h=${privacyHash}`;
        }

        return newUrl;
    }

    /**
     * Add or remove 'www' from a URL. The url needs to have http or https protocol.
     *
     * @param url URL to modify.
     * @returns Modified URL.
     */
    static addOrRemoveWWW(url: string): string {
        if (url) {
            if (url.match(/http(s)?:\/\/www\./)) {
                // Already has www. Remove it.
                url = url.replace('www.', '');
            } else {
                url = url.replace('https://', 'https://www.');
                url = url.replace('http://', 'http://www.');
            }
        }

        return url;
    }

    /**
     * Add params to a URL.
     *
     * @param url URL to add the params to.
     * @param params Object with the params to add.
     * @param options Other options.
     * @returns URL with params.
     */
    static addParamsToUrl(url: string, params?: Record<string, unknown>, options: CoreUrlAddParamsOptions = {}): string {
        // If it's an auto-login URL, add the params to the urltogo. extractUrlParams returns the urltogo already decoded.
        const urlParams = options.checkAutoLoginUrl ? CoreUrl.extractUrlParams(url) : undefined;
        let urlToTreat = urlParams?.urltogo ?? url;

        // Remove any existing anchor to add the params before it.
        const urlAndAnchor = urlToTreat.split('#');
        urlToTreat = urlAndAnchor[0];

        let separator = urlToTreat.includes('?') ? '&' : '?';

        for (const key in params) {
            let value = params[key];

            if (options.boolToNumber && typeof value === 'boolean') {
                // Convert booleans to 1 or 0.
                value = value ? '1' : '0';
            }

            // Ignore objects and undefined.
            if (typeof value !== 'object' && value !== undefined) {
                urlToTreat += `${separator + key  }=${value}`;
                separator = '&';
            }
        }

        // Re-add the anchor if any.
        if (urlAndAnchor.length > 1) {
            // Remove the URL from the array.
            urlAndAnchor.shift();

            // Use a join in case there is more than one #.
            urlToTreat += `#${urlAndAnchor.join('#')}`;
        }

        if (options.anchor) {
            urlToTreat += `#${options.anchor}`;
        }

        if (!urlParams?.urltogo) {
            return urlToTreat;
        }

        // Replace the urltogo with the treated one.
        return url.replace(encodeURIComponent(urlParams.urltogo), encodeURIComponent(urlToTreat));
    }

    /**
     * Given a URL and a text, return an HTML link.
     *
     * @param url URL.
     * @param text Text of the link.
     * @returns Link.
     */
    static buildLink(url: string, text: string): string {
        return `<a href="${url}">${text}</a>`;
    }

    /**
     * Check whether we can use tokenpluginfile.php endpoint for a certain URL.
     *
     * @param url URL to check.
     * @param siteUrl The URL of the site the URL belongs to.
     * @param accessKey User access key for tokenpluginfile.
     * @returns Whether tokenpluginfile.php can be used.
     */
    static canUseTokenPluginFile(url: string, siteUrl: string, accessKey?: string): boolean {
        // Do not use tokenpluginfile if site doesn't use slash params, the URL doesn't work.
        // Also, only use it for "core" pluginfile endpoints. Some plugins can implement their own endpoint (like customcert).
        return !CoreConstants.CONFIG.disableTokenFile && !!accessKey && !url.match(/[&?]file=/) && (
            url.startsWith(CorePath.concatenatePaths(siteUrl, 'pluginfile.php')) ||
            url.startsWith(CorePath.concatenatePaths(siteUrl, 'webservice/pluginfile.php'))) &&
            !CoreMedia.sourceUsesJavascriptPlayer({ src: url });
    }

    /**
     * Same as Javascript's decodeURI, but if an exception is thrown it will return the original URI.
     *
     * @param uri URI to decode.
     * @returns Decoded URI, or original URI if an exception is thrown.
     */
    static decodeURI(uri: string): string {
        try {
            return decodeURI(uri);
        } catch {
            // Error, use the original URI.
        }

        return uri;
    }

    /**
     * Same as Javascript's decodeURIComponent, but if an exception is thrown it will return the original URI.
     *
     * @param uri URI to decode.
     * @returns Decoded URI, or original URI if an exception is thrown.
     */
    static decodeURIComponent(uri: string): string {
        try {
            return decodeURIComponent(uri);
        } catch {
            // Error, use the original URI.
        }

        return uri;
    }

    /**
     * Extracts the parameters from a URL and stores them in an object.
     *
     * @param url URL to treat.
     * @returns Object with the params.
     */
    static extractUrlParams(url: string): CoreUrlParams {
        const regex = /[?&]+([^=&]+)=?([^&]*)?/gi;
        const subParamsPlaceholder = '@@@SUBPARAMS@@@';
        const params: CoreUrlParams = {};
        const urlAndHash = url.split('#');
        const questionMarkSplit = urlAndHash[0].split('?');
        let subParams: string;

        if (questionMarkSplit.length > 2) {
            // There is more than one question mark in the URL. This can happen if any of the params is a URL with params.
            // We only want to treat the first level of params, so we'll remove this second list of params and restore it later.
            questionMarkSplit.splice(0, 2);

            subParams = `?${questionMarkSplit.join('?')}`;
            urlAndHash[0] = urlAndHash[0].replace(subParams, subParamsPlaceholder);
        }

        urlAndHash[0].replace(regex, (match: string, key: string, value: string): string => {
            value = value !== undefined ? CoreUrl.decodeURIComponent(value) : '';
            // If key is an array (e.g. param[]), we'll treat it as a normal param (param) but
            // store the values as a comma separated list.
            if (key.endsWith('[]')) {
                key = key.slice(0, -2);
                if (params[key] === undefined) {
                    params[key] = value;
                } else {
                    params[key] += `,${value}`;
                }
            } else {
                params[key] = value;
            }

            if (subParams) {
                params[key] = params[key].replace(subParamsPlaceholder, subParams);
            }

            return match;
        });

        if (urlAndHash.length > 1) {
            // Remove the URL from the array.
            urlAndHash.shift();

            // Add the hash as a param with a special name. Use a join in case there is more than one #.
            params.urlHash = urlAndHash.join('#');
        }

        return params;
    }

    /**
     * Generic function for adding the wstoken to Moodle urls and for pointing to the correct script.
     * For download remote files from Moodle we need to use the special /webservice/pluginfile passing
     * the ws token as a get parameter.
     *
     * @param url The url to be fixed.
     * @param token Token to use.
     * @param siteUrl The URL of the site the URL belongs to.
     * @param accessKey User access key for tokenpluginfile.
     * @returns Fixed URL.
     */
    static fixPluginfileURL(url: string, token: string, siteUrl: string, accessKey?: string): string {
        if (!url) {
            return '';
        }

        url = url.replace(/&amp;/g, '&');

        const canUseTokenPluginFile = accessKey && CoreUrl.canUseTokenPluginFile(url, siteUrl, accessKey);

        // First check if we need to fix this url or is already fixed.
        if (!canUseTokenPluginFile && url.includes('token=')) {
            return url;
        }

        // Check if is a valid URL (contains the pluginfile endpoint) and belongs to the site.
        if (!CoreUrl.isPluginFileUrl(url) || !url.startsWith(CoreText.addEndingSlash(siteUrl))) {
            return url;
        }

        if (canUseTokenPluginFile) {
            // Use tokenpluginfile.php.
            url = url.replace(/(\/webservice)?\/pluginfile\.php/, `/tokenpluginfile.php/${accessKey}`);
        } else {
            // Use pluginfile.php. Some webservices returns directly the correct download url, others not.
            if (url.startsWith(CorePath.concatenatePaths(siteUrl, 'pluginfile.php'))) {
                url = url.replace('/pluginfile', '/webservice/pluginfile');
            }

            url = CoreUrl.addParamsToUrl(url, { token });
        }

        // Always send offline=1 (it's for external repositories).
        return CoreUrl.addParamsToUrl(url, { offline: '1', lang: CoreLang.getCurrentLanguageSync(CoreLangFormat.LMS) });
    }

    /**
     * Formats a URL, trim, lowercase, etc...
     *
     * @param url The url to be formatted.
     * @returns Fromatted url.
     */
    static formatURL(url: string): string {
        url = url.trim();

        // Check if the URL starts by http or https.
        if (! /^http(s)?:\/\/.*/i.test(url)) {
            // Test first allways https.
            url = `https://${url}`;
        }

        // http always in lowercase.
        url = url.replace(/^http/i, 'http');
        url = url.replace(/^https/i, 'https');

        // Replace last slash.
        url = url.replace(/\/$/, '');

        return url;
    }

    /**
     * Returns the Youtube Embed Video URL or undefined if not found.
     *
     * @param url URL
     * @returns Youtube Embed Video URL or undefined if not found.
     */
    static getYoutubeEmbedUrl(url?: string): string | void {
        if (!url) {
            return;
        }

        let videoId = '';
        const params: CoreUrlParams = {};

        url = CoreText.decodeHTML(url);

        // Get the video ID.
        let match = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);

        if (match && match[2].length === 11) {
            videoId = match[2];
        }

        // No videoId, do not continue.
        if (!videoId) {
            return;
        }

        // Now get the playlist (if any).
        match = url.match(/[?&]list=([^#&?]+)/);

        if (match && match[1]) {
            params.list = match[1];
        }

        // Now get the start time (if any).
        match = url.match(/[?&]start=(\d+)/);

        if (match && match[1]) {
            params.start = parseInt(match[1], 10).toString();
        } else {
            // No start param, but it could have a time param.
            match = url.match(/[?&]t=(\d+h)?(\d+m)?(\d+s?)?/);
            if (match) {
                const start = (match[1] ? parseInt(match[1], 10) * CoreTimeConstants.SECONDS_HOUR : 0) +
                    (match[2] ? parseInt(match[2], 10) * CoreTimeConstants.SECONDS_MINUTE : 0) +
                    (match[3] ? parseInt(match[3], 10) : 0);
                params.start = start.toString();
            }
        }

        return CoreUrl.addParamsToUrl(`https://www.youtube.com/embed/${videoId}`, params);
    }

    /**
     * Given a URL, returns what's after the last '/' without params.
     * Example:
     * http://mysite.com/a/course.html?id=1 -> course.html
     *
     * @param url URL to treat.
     * @returns Last file without params.
     */
    static getLastFileWithoutParams(url: string): string {
        const parsedUrl = CoreUrl.parse(url);
        if (!parsedUrl) {
            return '';
        }
        const path = parsedUrl.path ?? '';

        return path.split('/').pop() ?? '';
    }

    /**
     * Return the array of arguments of the pluginfile or tokenpluginfile url.
     *
     * @param url URL to get the args.
     * @returns The args found, undefined if not a pluginfile.
     */
    static getPluginFileArgs(url: string): string[] | undefined {
        let args: string[] = [];

        if (CoreUrl.isPluginFileUrl(url)) {
            const relativePath = url.substring(url.indexOf('/pluginfile.php') + 16);
            args = relativePath.split('/');
        } else if (CoreUrl.isTokenPluginFileUrl(url)) {
            const relativePath = url.substring(url.indexOf('/tokenpluginfile.php') + 21);
            args = relativePath.split('/');
            args.shift(); // Remove the token.
        }

        if (args.length < 3) {
            // To be a plugin file it should have at least contextId, Component and Filearea.
            return;
        }

        return args;
    }

    /**
     * Get the protocol from a URL.
     * E.g. http://www.google.com returns 'http'.
     *
     * @param url URL to treat.
     * @returns Protocol, undefined if no protocol found.
     */
    static getUrlProtocol(url: string): string | undefined {
        return CoreUrl.parse(url)?.protocol;
    }

    /**
     * Gets a username from a URL like: user@mysite.com.
     *
     * @param url URL to treat.
     * @returns Username. Undefined if no username found.
     * @todo Use CoreUrl.parse. It cannot use it right now because it won't detect username on custom URL with double protocol.
     */
    static getUsernameFromUrl(url: string): string | undefined {
            if (!url.includes('@')) {
                return;
            }

            // Get URL without protocol.
            const withoutProtocol = url.replace(/^[^?@/]*:\/\//, '');
            const matches = withoutProtocol.match(/[^@]*/);

            // Make sure that @ is at the start of the URL, not in a param at the end.
            if (matches && matches.length && !matches[0].match(/[/|?]/)) {
                const credentials = matches[0];

                return credentials.split(':')[0];
            }
    }

    /**
     * Returns if a URL has any protocol (not a relative URL).
     *
     * @param url The url to test against the pattern.
     * @returns Whether the url is absolute.
     */
    static isAbsoluteURL(url: string): boolean {
        return /^[^:]{2,}:\/\//i.test(url) || /^(tel:|mailto:|geo:)/.test(url);
    }

    /**
     * Returns if a URL is downloadable: plugin file OR theme/image.php OR gravatar.
     *
     * @param url The URL to test.
     * @returns Whether the URL is downloadable.
     */
    static isDownloadableUrl(url: string): boolean {
        return CoreUrl.isPluginFileUrl(url) ||
            CoreUrl.isTokenPluginFileUrl(url) ||
            CoreUrl.isThemeImageUrl(url) ||
            CoreUrl.isGravatarUrl(url);
    }

    /**
     * Returns if a URL is a gravatar URL.
     *
     * @param url The URL to test.
     * @returns Whether the URL is a gravatar URL.
     */
    static isGravatarUrl(url: string): boolean {
        return url?.includes('gravatar.com/avatar') ?? false;
    }

    /**
     * Check if a URL uses http or https protocol.
     *
     * @param url The url to test.
     * @returns Whether the url uses http or https protocol.
     * @todo Use CoreUrl.parse
     */
    static isHttpURL(url: string): boolean {
        return /^https?:\/\/.+/i.test(url);
    }

    /**
     * Determine whether a URL is local, non-local, or unknown using only the URL.
     * Domain names (including .local) can resolve to any address, so their locality is unknown until native resolution.
     *
     * @param url URL to check.
     * @returns Locality status.
     */
    static getLocalNetworkUrlStatus(url: string): CoreUrlLocalNetworkStatus {
        const domain = CoreUrl.parse(url)?.domain?.toLowerCase();
        if (!domain) {
            return CoreUrlLocalNetworkStatus.Unknown;
        }

        if (domain === 'localhost') {
            return CoreUrlLocalNetworkStatus.Local;
        }

        if (domain.startsWith('[') && domain.endsWith(']')) {
            const groups = CoreUrl.parseIPv6(domain.slice(1, -1));

            if (!groups) {
                return CoreUrlLocalNetworkStatus.NonLocal;
            }

            return CoreUrl.isLocalIPv6(groups) ? CoreUrlLocalNetworkStatus.Local : CoreUrlLocalNetworkStatus.NonLocal;
        }

        const octets = CoreUrl.parseIPv4(domain);
        if (octets) {
            return CoreUrl.isLocalIPv4(octets) ? CoreUrlLocalNetworkStatus.Local : CoreUrlLocalNetworkStatus.NonLocal;
        }

        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(domain)) {
            return CoreUrlLocalNetworkStatus.NonLocal;
        }

        return CoreUrlLocalNetworkStatus.Unknown;
    }

    /**
     * Parse an IPv4 address.
     *
     * @param address Address, e.g. 192.168.0.1.
     * @returns The 4 octets, null if it isn't a valid IPv4 address.
     */
    protected static parseIPv4(address: string): number[] | null {
        if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) {
            return null;
        }

        const octets = address.split('.').map(Number);

        return octets.every(octet => octet <= 255) ? octets : null;
    }

    /**
     * Parse an IPv6 address (without brackets).
     *
     * @param address Address, e.g. fd00::1, fe80::1%eth0 or ::ffff:192.168.0.1.
     * @returns The 8 groups of 16 bits, null if it isn't a valid IPv6 address.
     */
    protected static parseIPv6(address: string): number[] | null {
        // Remove the zone ID, it isn't relevant to know if it's a local address.
        address = address.split('%')[0];

        // Convert an embedded IPv4 address to 2 hexadecimal groups.
        const lastColonIndex = address.lastIndexOf(':');
        const ipv4 = CoreUrl.parseIPv4(address.substring(lastColonIndex + 1));
        if (ipv4) {
            const high = (ipv4[0] * 256 + ipv4[1]).toString(16);
            const low = (ipv4[2] * 256 + ipv4[3]).toString(16);

            address = `${address.substring(0, lastColonIndex + 1)}${high}:${low}`;
        }

        const parseGroups = (groups: string): number[] | null => {
            if (!groups) {
                return [];
            }

            const parts = groups.split(':');

            return parts.every(part => /^[0-9a-f]{1,4}$/i.test(part)) ? parts.map(part => parseInt(part, 16)) : null;
        };

        const halves = address.split('::');
        if (halves.length > 2) {
            return null;
        }

        const head = parseGroups(halves[0]);
        const tail = halves.length === 2 ? parseGroups(halves[1]) : [];
        if (!head || !tail) {
            return null;
        }

        if (halves.length === 1) {
            return head.length === 8 ? head : null;
        }

        // The "::" replaces one or more groups of zeros.
        const missingGroups = 8 - head.length - tail.length;

        return missingGroups >= 1 ? [...head, ...new Array<number>(missingGroups).fill(0), ...tail] : null;
    }

    /**
     * Check whether an IPv4 address belongs to a local network: loopback, private or link-local.
     *
     * @param octets The 4 octets of the address.
     * @returns Whether it's a local address.
     */
    protected static isLocalIPv4(octets: number[]): boolean {
        const [first, second] = octets;

        return first === 10 ||
            first === 127 ||
            (first === 172 && second >= 16 && second <= 31) ||
            (first === 192 && second === 168) ||
            (first === 169 && second === 254);
    }

    /**
     * Check whether an IPv6 address belongs to a local network: loopback, unique local, link-local or an IPv4-mapped local
     * address.
     *
     * @param groups The 8 groups of 16 bits of the address.
     * @returns Whether it's a local address.
     */
    protected static isLocalIPv6(groups: number[]): boolean {
        const [first] = groups;

        // Loopback (::1).
        if (groups.slice(0, 7).every(group => group === 0) && groups[7] === 1) {
            return true;
        }

        // Unique local (fc00::/7) and link-local (fe80::/10).
        if ((first >= 0xfc00 && first <= 0xfdff) || (first >= 0xfe80 && first <= 0xfebf)) {
            return true;
        }

        // IPv4-mapped (::ffff:0:0/96).
        if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
            return CoreUrl.isLocalIPv4([
                Math.floor(groups[6] / 256),
                groups[6] % 256,
                Math.floor(groups[7] / 256),
                groups[7] % 256,
            ]);
        }

        return false;
    }

    /**
     * Check whether an URL belongs to a local file.
     *
     * @param url URL to check.
     * @returns Whether the URL belongs to a local file.
     */
    static isLocalFileUrl(url: string): boolean {
        const urlParts = CoreUrl.parse(url);

        return CoreUrl.isLocalFileUrlScheme(urlParts?.protocol || '', urlParts?.domain || '');
    }

    /**
     * Check whether a URL scheme belongs to a local file.
     *
     * @param scheme Scheme to check.
     * @param domain Domain to check.
     * @returns Whether the scheme belongs to a local file.
     */
    static isLocalFileUrlScheme(scheme: string, domain: string): boolean {
        if (!scheme) {
            return false;
        }
        scheme = scheme.toLowerCase();

        return scheme === 'cdvfile' ||
                scheme === 'file' ||
                scheme === 'filesystem' ||
                scheme === CoreConstants.CONFIG.ioswebviewscheme ||
                (CorePlatform.isMobile() && scheme === 'http' && domain === 'localhost'); // @todo Get served domain from ENV.
    }

    /**
     * Returns if a URL is a pluginfile URL.
     *
     * @param url The URL to test.
     * @returns Whether the URL is a pluginfile URL.
     */
    static isPluginFileUrl(url: string): boolean {
        return url.includes('/pluginfile.php');
    }

    /**
     * Returns if a URL is a tokenpluginfile URL.
     *
     * @param url The URL to test.
     * @returns Whether the URL is a tokenpluginfile URL.
     */
    static isTokenPluginFileUrl(url: string): boolean {
        return url.includes('/tokenpluginfile.php');
    }

    /**
     * Returns if a URL is a theme image URL.
     *
     * @param imageUrl The URL to test.
     * @param siteUrl The Site Url.
     * @returns Whether the URL is a theme image URL.
     */
    static isThemeImageUrl(imageUrl: string, siteUrl?: string): boolean {
        if (siteUrl) {
            return imageUrl.startsWith(`${siteUrl}/theme/image.php`);
        }

        return imageUrl?.includes('/theme/image.php') ?? false;
    }

    /**
     * Returns an specific param from an image URL.
     *
     * @param imageUrl Image Url
     * @param param Param to get from the URL.
     * @param siteUrl Site URL.
     * @returns Param from the URL.
     */
    static getThemeImageUrlParam(imageUrl: string, param: string, siteUrl?: string): string {
        if (!CoreUrl.isThemeImageUrl(imageUrl, siteUrl)) {
            // Cannot be guessed.
            return '';
        }

        const matches = imageUrl.match('/theme/image.php/(.*)');
        if (matches?.[1]) {
            // Slash arguments found.
            const slasharguments = matches[1].split('/');

            if (slasharguments.length < 4) {
                // Image not found, malformed URL.
                return '';
            }

            // Join from the third element to the end.
            const image = slasharguments.slice(3).join('/');
            switch (param) {
                case 'theme':
                    return slasharguments[0];
                case 'component':
                    return slasharguments[1];
                case 'rev':
                    return slasharguments[2];
                case 'image':
                    // Remove possible url params.
                    return CoreUrl.removeUrlParts(image, [CoreUrlPartNames.Query, CoreUrlPartNames.Fragment]);
                default:
                    return CoreUrl.extractUrlParams(image)[param] || '';
            }

        }

        // URL arguments found.
        const iconParams = CoreUrl.extractUrlParams(imageUrl);

        switch (param) {
            case 'theme':
                return iconParams[param] || 'standard';
            case 'component':
                return iconParams[param] || 'core';
            case 'rev':
                return iconParams[param] || '-1';
            case 'svg':
                return iconParams[param] || '1';
            case 'image':
            default:
                return iconParams[param] || '';
        }
    }

    /**
     * Returns the URL without the desired parts.
     *
     * @param url URL to treat.
     * @param parts Parts to remove.
     * @returns URL without the parts.
     */
    static removeUrlParts(url: string, parts: CoreUrlPartNames | CoreUrlPartNames[]): string {
        if (!url) {
            return url;
        }

        if (!Array.isArray(parts)) {
            parts = [parts];
        }

        parts.forEach((part) => {
            switch (part) {
                case CoreUrlPartNames.WWWInDomain:
                    // Remove www, no protocol.
                    url = url.replace(/^www./, '');
                    // Remove www, with protocol.
                    url = url.replace(/\/\/www./, '//');
                    break;
                case CoreUrlPartNames.Protocol:
                    // Remove the protocol from url. Only the first one, the path and params can contain other URLs.
                    url = url.replace(/^([a-z][a-z0-9+.-]*:)?\/\//i, '');
                    break;
                case CoreUrlPartNames.Query:
                    url = url.match(/^[^?]+/)?.[0] || '';
                    break;
                case CoreUrlPartNames.Fragment:
                    url = url.split('#')[0];
                    break;
            }
        });

        return url;
    }

    /**
     * Modifies a pluginfile URL to use the default pluginfile script instead of the webservice one.
     *
     * @param url The url to be fixed.
     * @param siteUrl The URL of the site the URL belongs to.
     * @returns Modified URL.
     */
    static unfixPluginfileURL(url: string, siteUrl?: string): string {
        if (!url) {
            return '';
        }

        url = url.replace(/&amp;/g, '&');

        // It site URL is supplied, check if the URL belongs to the site.
        if (siteUrl && !url.startsWith(CoreText.addEndingSlash(siteUrl))) {
            return url;
        }

        // Check tokenpluginfile first.
        url = url.replace(/\/tokenpluginfile\.php\/[^/]+\//, '/pluginfile.php/');

        // Treat webservice/pluginfile case.
        url = url.replace(/\/webservice\/pluginfile\.php\//, '/pluginfile.php/');

        // Make sure the URL doesn't contain the token.
        url = url.replace(/([?&])token=[^&]*&?/, '$1');

        return url;
    }

    /**
     * Check whether a URL needs (or could need) a referer to work.
     *
     * @param url URL to check.
     * @returns Whether the URL needs a referer.
     */
    static urlNeedsReferer(url: string): boolean {
        return (CorePlatform.isIOS() && CoreUrl.isYoutubeURL(url)) || CoreUrl.isVimeoVideoUrl(url);
    }

    /**
     * Get the URL to use to view a URL adding a site referer.
     *
     * @param url URL to treat.
     * @param siteUrl The URL of the site to use for the referer.
     * @returns URL to use to add a referer.
     */
    static toRefererScriptUrl(url: string, siteUrl: string): string {
        return CorePath.concatenatePaths(siteUrl, 'admin/tool/mobile/referer.php') + '?url=' + encodeURIComponent(url);
    }

    /**
     * Check if a URL is a referer script URL.
     *
     * @param url URL to check.
     * @param siteUrl The URL of the site to use for the referer.
     * @returns Whether the URL is a referer script URL.
     */
    static isRefererScriptUrl(url: string, siteUrl: string): boolean {
        return url.startsWith(CorePath.concatenatePaths(siteUrl, 'admin/tool/mobile/referer.php'));
    }

    /**
     * Checks if 'candidateUrl' is a subpath of 'rootUrl'. It ignores 'www' and whether the protocol is http or https.
     * URLs using other protocols or including credentials are never considered a subpath.
     *
     * @param rootUrl The parent URL to compare against.
     * @param candidateUrl The URL that might be a subpath.
     * @returns True if candidateUrl is within rootUrl.
     */
    static isSubpathOf(rootUrl: string, candidateUrl?: string): boolean {
        const root = CoreUrl.parseForComparison(rootUrl);
        const candidate = CoreUrl.parseForComparison(candidateUrl);

        return !!root && !!candidate && candidate.host === root.host && candidate.path.startsWith(root.path);
    }

    /**
     * Get the host and path of an http(s) URL, normalized to be able to compare them with the ones from another URL.
     * It uses the native URL parser to make sure the result matches the URL that the browser would actually load.
     *
     * @param url URL to parse. The protocol is optional.
     * @returns Host (with port, without www) and path (with ending slash). Undefined if it's not a valid absolute http(s) URL.
     */
    protected static parseForComparison(url?: string): { host: string; path: string } | undefined {
        url = url?.trim();
        if (!url) {
            return;
        }

        if (url.startsWith('//')) {
            url = `https:${url}`;
        } else if (/^[/\\]/.test(url)) {
            // Relative URL. Don't parse it, the parser would treat the first folder as the host.
            return;
        } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
            url = `https://${url}`;
        }

        try {
            const { protocol, username, password, host, pathname } = new URL(url);
            if (!['http:', 'https:'].includes(protocol) || username || password) {
                return;
            }

            return {
                host: host.replace(/^www\./, ''),
                // Ensure trailing slash so we don't match "site.com/foo" with "site.com/foobar"
                path: CoreText.addEndingSlash(pathname),
            };
        } catch {
            // Invalid URL.
            return;
        }
    }

}

export type CoreUrlParams = { [key: string]: string };

/**
 * Options for addParamsToUrl.
 */
export type CoreUrlAddParamsOptions = {
    anchor?: string; // Anchor text if needed.
    boolToNumber?: boolean; // Whether to convert bools to 1 / 0.
    checkAutoLoginUrl?: boolean; // Whether the URL could be an auto-login URL. If so, any param will be added to the urltogo.
};

/**
 * Options for buildMapsURL.
 */
export type CoreUrlMapsUrlOptions = {
    query?: string; // The query to search in the map.
    coordinates?: {
        latitude?: number;
        longitude?: number;
    };
};
