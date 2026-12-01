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

import { Injectable } from '@angular/core';
import { AgeCheckResult } from 'cordova-plugin-moodleapp';

import { CoreConstants, CoreTimeConstants } from '@/core/constants';
import { CorePromisedValue } from '@classes/promised-value';
import { CoreNative } from '@features/native/services/native';
import { makeSingleton } from '@singletons';
import { CoreLogger } from '@static/logger';
import { CorePromiseUtils } from '@static/promise-utils';
import { CoreText } from '@static/text';

/**
 * Service to check the age range of the user using the OS APIs (Play Age Signals in Android, Declared Age Range in iOS).
 *
 * IMPORTANT: The age range must only be used to provide age-appropriate access. It must never be sent anywhere
 * (web services, analytics...) and it must never be logged.
 */
@Injectable({ providedIn: 'root' })
export class CoreAgeCheckService {

    protected static readonly STORAGE_COLLECTION = 'agecheck';
    protected static readonly STORAGE_NAME = 'range';

    // Time to keep the age range stored to use it as a fallback if the OS API fails.
    protected static readonly CACHE_EXPIRATION_TIME = 30 * CoreTimeConstants.MILLISECONDS_DAY;
    // Time a in-memory result is considered valid. After that, it'll be requested again.
    protected static readonly RESULT_VALIDITY_TIME = CoreTimeConstants.MILLISECONDS_DAY;
    // Max time to wait for the result. The user might have to answer a system prompt, so it needs to be generous.
    protected static readonly RESULT_TIMEOUT = 20 * CoreTimeConstants.MILLISECONDS_SECOND;
    // Time to wait to try again to get the age range from the OS if the last attempt failed.
    protected static readonly RETRY_INTERVAL = CoreTimeConstants.MILLISECONDS_MINUTE;

    protected static readonly NOT_REGULATED: CoreAgeCheckResult = { regulated: false };

    protected logger = CoreLogger.getInstance('CoreAgeCheck');
    protected result?: CoreAgeCheckResult;
    protected resultExpirationTime = 0; // Time when the result in memory expires and needs to be requested again.
    protected fetchPromise?: Promise<void>;
    protected appReady = new CorePromisedValue<void>();

    /**
     * Check if the age check is enabled in the app.
     *
     * @returns Whether it's enabled.
     */
    isEnabled(): boolean {
        return !!CoreConstants.CONFIG.checkUserAge;
    }

    /**
     * Notify that the app is ready (splash screen has been hidden). The OS can display a prompt to the user when the age
     * is requested, so the age won't be requested until this function is called.
     */
    setAppReady(): void {
        this.appReady.resolve();
    }

    /**
     * Get the result of the age check. It's requested to the OS if there's no valid result in memory.
     *
     * This function never fails. If the age cannot be obtained, the user will be considered to be in a region without
     * age restrictions (unless there's a valid age range stored from a previous check).
     *
     * @returns Promise resolved with the result.
     */
    async getResult(): Promise<CoreAgeCheckResult> {
        if (!this.isEnabled()) {
            return CoreAgeCheckService.NOT_REGULATED;
        }

        // Try to use in-memory result to avoid performing too many requests to the native layer.
        if (this.result && Date.now() < this.resultExpirationTime) {
            return this.result;
        }

        await this.appReady;

        try {
            await CorePromiseUtils.timeoutPromise(this.fetchResult(), CoreAgeCheckService.RESULT_TIMEOUT);
        } catch {
            // The check is taking too long, don't wait for it. The result will be updated when the check finishes.
            this.logger.warn('Timeout getting the age range');

            return this.result ?? await this.getCachedResult() ?? CoreAgeCheckService.NOT_REGULATED;
        }

        return this.result ?? CoreAgeCheckService.NOT_REGULATED;
    }

    /**
     * Invalidate the in-memory cached result so next getResult call requests the native API again.
     */
    invalidateMemoryCache(): void {
        this.resultExpirationTime = 0;
        this.result = undefined;
    }

    /**
     * Request the age range to the OS and update the result. If there's already a request in progress, wait for it instead.
     *
     * @returns Promise resolved when done. It never fails.
     */
    protected fetchResult(): Promise<void> {
        this.fetchPromise = this.fetchPromise ?? this.doFetchResult().finally(() => {
            this.fetchPromise = undefined;
        });

        return this.fetchPromise;
    }

    /**
     * Request the age range to the OS and update the result.
     *
     * @returns Promise resolved when done.
     */
    protected async doFetchResult(): Promise<void> {
        let nativeResult: AgeCheckResult | undefined;

        try {
            nativeResult = await CoreNative.plugin('ageCheck')?.getAgeRange();
        } catch (error) {
            // Only log the error code, the error shouldn't contain any age information.
            this.logger.error(`Error getting the age range: ${typeof error?.code === 'string' ? error.code : 'unknown'}`);
        }

        if (nativeResult) {
            const result = this.parseNativeResult(nativeResult);

            this.resultExpirationTime = Date.now() + CoreAgeCheckService.RESULT_VALIDITY_TIME;
            this.result = result;

            await CorePromiseUtils.ignoreErrors(this.storeResult(result));

            return;
        }

        // Keep the previous result if there is one. Otherwise, use the one stored from a previous check, if valid.
        this.resultExpirationTime = Date.now() + CoreAgeCheckService.RETRY_INTERVAL;
        this.result = this.result ?? await this.getCachedResult() ?? CoreAgeCheckService.NOT_REGULATED;
    }

    /**
     * Convert the result returned by the plugin to a result that only contains the data needed by the app.
     *
     * @param nativeResult Result returned by the plugin.
     * @returns Result.
     */
    protected parseNativeResult(nativeResult: AgeCheckResult): CoreAgeCheckResult {
        if (!nativeResult.regulated) {
            return CoreAgeCheckService.NOT_REGULATED;
        }

        if (nativeResult.status === 'shared' && typeof nativeResult.ageLower === 'number') {
            return {
                regulated: true,
                ageRange: { lower: nativeResult.ageLower, upper: nativeResult.ageUpper ?? undefined },
            };
        }

        if (nativeResult.status === 'verification_required') {
            return { regulated: true, verificationRequired: true };
        }

        // Age not shared or not available.
        return { regulated: true };
    }

    /**
     * Store the result in the secure storage to use it if the OS API fails in the future.
     * Only the age range is stored, and only if it's needed to validate the access to a site.
     *
     * @param result Result to store.
     */
    protected async storeResult(result: CoreAgeCheckResult): Promise<void> {
        const secureStorage = CoreNative.plugin('secureStorage');
        if (!secureStorage) {
            return;
        }

        const data: CoreAgeCheckStoredData = {
            ...result,
            time: Date.now(),
        };

        await secureStorage.store(
            { [CoreAgeCheckService.STORAGE_NAME]: JSON.stringify(data) },
            CoreAgeCheckService.STORAGE_COLLECTION,
        );
    }

    /**
     * Get the result stored from a previous check.
     *
     * @returns Age check result, undefined if there's none or it has expired.
     */
    protected async getCachedResult(): Promise<CoreAgeCheckResult | undefined> {
        const stored = await CorePromiseUtils.ignoreErrors(
            CoreNative.plugin('secureStorage')?.get(CoreAgeCheckService.STORAGE_NAME, CoreAgeCheckService.STORAGE_COLLECTION),
        );
        const value = stored?.[CoreAgeCheckService.STORAGE_NAME];
        if (!value) {
            return;
        }

        const data = CoreText.parseJSON<CoreAgeCheckStoredData | null>(value, null);
        if (!data || (Date.now() - data.time > CoreAgeCheckService.CACHE_EXPIRATION_TIME)) {
            return;
        }

        return {
            regulated: data.regulated,
            verificationRequired: data.verificationRequired,
            ageRange: data.ageRange,
        };
    }

}

export const CoreAgeCheck = makeSingleton(CoreAgeCheckService);

/**
 * Result of the age check.
 */
export type CoreAgeCheckResult = {
    regulated: boolean; // Whether the user is in a region with age restrictions.
    verificationRequired?: boolean; // Whether the user must complete age verification in Google Play.
    ageRange?: CoreAgeRange; // Age range of the user. Undefined if the region isn't regulated or the age isn't known.
};

/**
 * Age range of the user.
 */
export type CoreAgeRange = {
    lower: number; // Inclusive lower bound.
    upper?: number; // Inclusive upper bound. Undefined for the highest band (e.g. 18+).
};

/**
 * Data stored in the secure storage.
 */
type CoreAgeCheckStoredData = CoreAgeCheckResult & {
    time: number; // Time when the age range was obtained.
};
