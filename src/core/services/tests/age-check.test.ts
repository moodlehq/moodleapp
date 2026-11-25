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

import { AgeCheckResult } from 'cordova-plugin-moodleapp';

import { CoreConstants, CoreTimeConstants } from '@/core/constants';
import { mockSingleton } from '@/testing/utils';
import { CoreNative, CoreNativeService } from '@features/native/services/native';
import { CoreAgeCheckService } from '@services/age-check';
import { CorePlatform, CorePlatformService } from '@services/platform';
import { Subject } from 'rxjs';

describe('CoreAgeCheckService', () => {

    const STORAGE_NAME = 'range';
    const NOT_REGULATED: AgeCheckResult = { regulated: false, status: 'unavailable', ageLower: null, ageUpper: null };

    let service: CoreAgeCheckService;
    let getAgeRange: jest.Mock;
    let secureStorage: { get: jest.Mock; store: jest.Mock; delete: jest.Mock };
    const previousCheckUserAge = CoreConstants.CONFIG.checkUserAge;

    const storedValue = (data: {
        regulated: boolean;
        ageRange?: { lower: number; upper?: number };
        verificationRequired?: boolean;
        time: number;
    }) => ({ [STORAGE_NAME]: JSON.stringify(data) });

    beforeEach(() => {
        CoreConstants.CONFIG.checkUserAge = true;

        getAgeRange = jest.fn().mockResolvedValue(NOT_REGULATED);
        secureStorage = {
            get: jest.fn().mockResolvedValue({}),
            store: jest.fn().mockResolvedValue(undefined),
            delete: jest.fn().mockResolvedValue(undefined),
        };
        mockSingleton(CoreNative, {
            plugin: jest.fn((name: string) => (name === 'ageCheck' ? { getAgeRange } : secureStorage)) as unknown as
                CoreNativeService['plugin'],
        });

        // Use a new subject, otherwise the services created in previous tests would still react to resume events.
        mockSingleton(CorePlatform, { resume: new Subject<void>() as CorePlatformService['resume'] });

        service = new CoreAgeCheckService();
    });

    afterEach(() => {
        CoreConstants.CONFIG.checkUserAge = previousCheckUserAge;
    });

    it('does nothing if the age check is disabled', async () => {
        CoreConstants.CONFIG.checkUserAge = false;

        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: false });
        expect(getAgeRange).not.toHaveBeenCalled();
    });

    it('waits until the app is ready, and only requests the age once', async () => {
        const result = service.getResult();
        await Promise.resolve();

        expect(getAgeRange).not.toHaveBeenCalled();

        service.setAppReady();
        await result;
        await service.getResult();

        expect(getAgeRange).toHaveBeenCalledTimes(1);
    });

    it('returns not regulated if the user is not in a region with age restrictions', async () => {
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: false });
        expect(secureStorage.store).toHaveBeenCalled();
        expect(JSON.parse(secureStorage.store.mock.calls[0][0][STORAGE_NAME])).toEqual({
            regulated: false,
            time: expect.any(Number),
        });
        expect(secureStorage.delete).not.toHaveBeenCalled();
    });

    it('returns the age range and stores it if the user shared it', async () => {
        getAgeRange.mockResolvedValue({ regulated: true, status: 'shared', ageLower: 13, ageUpper: 15 });
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: true, ageRange: { lower: 13, upper: 15 } });

        const [data, collection] = secureStorage.store.mock.calls[0];
        expect(collection).toBe('agecheck');
        expect(JSON.parse(data[STORAGE_NAME])).toEqual({
            regulated: true,
            ageRange: { lower: 13, upper: 15 },
            time: expect.any(Number),
        });
    });

    it('returns an age range without upper bound for the highest band', async () => {
        getAgeRange.mockResolvedValue({ regulated: true, status: 'shared', ageLower: 18, ageUpper: null });
        service.setAppReady();

        const result = await service.getResult();

        expect(result.ageRange?.lower).toBe(18);
        expect(result.ageRange?.upper).toBeUndefined();
    });

    it('returns unknown age if status is not_shared', async () => {
        getAgeRange.mockResolvedValue({ regulated: true, status: 'not_shared', ageLower: null, ageUpper: null });
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: true });
        expect(secureStorage.store).toHaveBeenCalled();
        expect(JSON.parse(secureStorage.store.mock.calls[0][0][STORAGE_NAME])).toEqual({
            regulated: true,
            time: expect.any(Number),
        });
        expect(secureStorage.delete).not.toHaveBeenCalled();
    });

    it('returns verification required if status is verification_required', async () => {
        getAgeRange.mockResolvedValue({ regulated: true, status: 'verification_required', ageLower: null, ageUpper: null });
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: true, verificationRequired: true });
        expect(secureStorage.store).toHaveBeenCalled();
        expect(JSON.parse(secureStorage.store.mock.calls[0][0][STORAGE_NAME])).toEqual({
            regulated: true,
            verificationRequired: true,
            time: expect.any(Number),
        });
        expect(secureStorage.delete).not.toHaveBeenCalled();
    });

    it('uses the stored age range if the request fails', async () => {
        getAgeRange.mockRejectedValue({ code: 'NETWORK_ERROR' });
        secureStorage.get.mockResolvedValue(
            storedValue({
                regulated: true,
                ageRange: { lower: 16, upper: 17 },
                time: Date.now() - CoreTimeConstants.MILLISECONDS_DAY,
            }),
        );
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: true, ageRange: { lower: 16, upper: 17 } });
    });

    it('ignores the stored age range if it has expired', async () => {
        getAgeRange.mockRejectedValue({ code: 'NETWORK_ERROR' });
        secureStorage.get.mockResolvedValue(
            storedValue({
                regulated: true,
                ageRange: { lower: 16, upper: 17 },
                time: Date.now() - 31 * CoreTimeConstants.MILLISECONDS_DAY,
            }),
        );
        service.setAppReady();

        expect(await service.getResult()).toEqual({ regulated: false });
    });

    it('retries after a minute if the request fails', async () => {
        getAgeRange.mockRejectedValue({ code: 'NETWORK_ERROR' });
        service.setAppReady();

        await service.getResult();
        await service.getResult();

        expect(getAgeRange).toHaveBeenCalledTimes(1);

        getAgeRange.mockResolvedValue({ regulated: true, status: 'shared', ageLower: 13, ageUpper: 15 });
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * CoreTimeConstants.MILLISECONDS_MINUTE);

        expect(await service.getResult()).toEqual({ regulated: true, ageRange: { lower: 13, upper: 15 } });
        expect(getAgeRange).toHaveBeenCalledTimes(2);
    });

    it('returns the stored age range if the request takes too long', async () => {
        jest.useFakeTimers();

        getAgeRange.mockReturnValue(new Promise(() => {
            // Never resolves.
        }));
        secureStorage.get.mockResolvedValue(
            storedValue({
                regulated: true,
                ageRange: { lower: 13, upper: 15 },
                time: Date.now(),
            }),
        );
        service.setAppReady();

        const result = service.getResult();
        await jest.advanceTimersByTimeAsync(20000);

        expect(await result).toEqual({ regulated: true, ageRange: { lower: 13, upper: 15 } });
    });

    it('invalidates the memory cache and requests the native result again', async () => {
        service.setAppReady();
        await service.getResult();
        await service.getResult();

        expect(getAgeRange).toHaveBeenCalledTimes(1);

        service.invalidateMemoryCache();
        await service.getResult();

        expect(getAgeRange).toHaveBeenCalledTimes(2);
    });

    it('only checks again on resume after a day', async () => {
        service.setAppReady();
        await service.getResult();

        CorePlatform.resume.next();
        await Promise.resolve();

        expect(getAgeRange).toHaveBeenCalledTimes(1);
    });

    it('keeps the previous result if a check on resume fails', async () => {
        getAgeRange.mockResolvedValue({ regulated: true, status: 'shared', ageLower: 13, ageUpper: 15 });
        service.setAppReady();
        await service.getResult();

        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * CoreTimeConstants.MILLISECONDS_DAY);
        getAgeRange.mockRejectedValue({ code: 'INTERNAL_ERROR' });
        CorePlatform.resume.next();
        await new Promise(resolve => setTimeout(resolve));

        expect(await service.getResult()).toEqual({ regulated: true, ageRange: { lower: 13, upper: 15 } });
    });

});
