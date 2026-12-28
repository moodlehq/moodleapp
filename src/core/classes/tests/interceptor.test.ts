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

import { HttpRequest, HttpResponse } from '@angular/common/http';
import { firstValueFrom, of } from 'rxjs';

import { coreInterceptorFn } from '../interceptor';

describe('CoreInterceptor', () => {

    afterEach(() => {
        delete window.moodleDesktop;
    });

    it('sends external HTTP requests through the desktop transport', async () => {
        const request = jest.fn().mockResolvedValue({
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': 'application/json' },
            body: new TextEncoder().encode('{"ok":true}'),
        });
        window.moodleDesktop = { request };

        const response = await firstValueFrom(coreInterceptorFn(
            new HttpRequest('POST', 'https://moodle.example/webservice', { wsfunction: 'core_site' }),
            () => of(new HttpResponse()),
        ));

        expect(request).toHaveBeenCalledWith(expect.objectContaining({
            url: 'https://moodle.example/webservice',
            method: 'POST',
            body: 'wsfunction=core_site',
        }));
        expect(response).toBeInstanceOf(HttpResponse);
        expect((response as HttpResponse<unknown>).body).toEqual({ ok: true });
    });

    it('keeps using Angular HTTP when the desktop transport is unavailable', async () => {
        const response = new HttpResponse({ body: 'browser response' });
        const next = jest.fn(() => of(response));

        await expect(firstValueFrom(coreInterceptorFn(
            new HttpRequest('GET', 'https://moodle.example/'),
            next,
        ))).resolves.toBe(response);

        expect(next).toHaveBeenCalled();
    });

    it('preserves failed desktop responses as HTTP errors', async () => {
        window.moodleDesktop = {
            request: jest.fn().mockResolvedValue({
                status: 503,
                statusText: 'Unavailable',
                headers: { 'content-type': 'application/json' },
                body: new TextEncoder().encode('{"message":"Unavailable"}'),
            }),
        };

        await expect(firstValueFrom(coreInterceptorFn(
            new HttpRequest('GET', 'https://moodle.example/'),
            () => of(new HttpResponse()),
        ))).rejects.toMatchObject({ status: 503 });
    });

});
