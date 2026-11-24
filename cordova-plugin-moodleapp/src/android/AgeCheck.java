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

package com.moodle.moodlemobile;

import android.util.Log;

import org.apache.cordova.CallbackContext;
import org.apache.cordova.CordovaPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import com.google.android.play.agesignals.AgeSignalsAccessRequest;
import com.google.android.play.agesignals.AgeSignalsException;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;
import com.google.android.play.agesignals.AgeSignalsRequest;
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;

/**
 * Gets the age range of the user using the Play Age Signals API.
 * https://developer.android.com/google/play/age-signals/overview
 *
 * IMPORTANT: Never log or return the raw values received from the API. Only return the derived values.
 */
public class AgeCheck extends CordovaPlugin {

    private static final String TAG = "AgeCheck";

    private AgeSignalsManager manager;

    @Override
    public boolean execute(String action, JSONArray args, CallbackContext callbackContext) {
        if (action.equals("getAgeRange")) {
            this.getAgeRange(callbackContext);

            return true;
        }

        return false;
    }

    /**
     * Get the age range of the user. It only requests the age range if the user is in a region with age restrictions,
     * otherwise Play Store could display a prompt to the user in regions where sharing the age is optional.
     *
     * @param callbackContext The callback context used when calling back into JavaScript.
     */
    private void getAgeRange(CallbackContext callbackContext) {
        try {
            if (this.manager == null) {
                this.manager = AgeSignalsManagerFactory.create(this.cordova.getActivity().getApplicationContext());
            }

            this.manager
                .getApplicableAgeFeatures(ApplicableAgeFeaturesRequest.builder().build())
                .addOnSuccessListener(result -> {
                    if (result.features().contains(ApplicableAgeFeature.MANDATORY_SHARING)) {
                        this.requestAccess(callbackContext);
                    } else {
                        // For now we'll only check user age if it's mandatory in the user's region.
                        this.sendResult(callbackContext, false, "unavailable", null, null);
                    }
                })
                .addOnFailureListener(exception -> this.sendError(callbackContext, exception));
        } catch (Throwable error) {
            this.sendError(callbackContext, error);
        }
    }

    /**
     * Request access to the age signals and get them if they're shared.
     *
     * @param callbackContext The callback context used when calling back into JavaScript.
     */
    private void requestAccess(CallbackContext callbackContext) {
        try {
            AgeSignalsAccessRequest request = AgeSignalsAccessRequest.builder()
                .setActivity(this.cordova.getActivity())
                .build();

            this.manager
                .requestAgeSignalsAccess(request)
                .addOnSuccessListener(result -> {
                    Integer status = result.ageSignalsStatus();

                    if (status != null && status == AgeSignalsStatus.SHARED) {
                        // User or parent has agreed to share age signals. Proceed to check the age signals.
                        this.checkAgeSignals(callbackContext);
                    } else if (status != null && status == AgeSignalsStatus.VERIFICATION_REQUIRED) {
                        // The user must complete age verification or resolve their supervision status through Google Play.
                        this.sendResult(callbackContext, true, "verification_required", null, null);
                    } else {
                        // Age signals not shared. The user may have declined or may not be eligible.
                        // This should not happen in regions where age signals are mandatory.
                        this.sendResult(callbackContext, true, "not_shared", null, null);
                    }
                })
                .addOnFailureListener(exception -> this.sendError(callbackContext, exception));
        } catch (Throwable error) {
            this.sendError(callbackContext, error);
        }
    }

    /**
     * Get the age range once the user has shared it.
     *
     * @param callbackContext The callback context used when calling back into JavaScript.
     */
    private void checkAgeSignals(CallbackContext callbackContext) {
        try {
            this.manager
                .checkAgeSignals(AgeSignalsRequest.builder().build())
                .addOnSuccessListener(result -> {
                    Integer ageLower = result.ageLower();

                    if (ageLower == null) {
                        // Both bounds are null, the age wasn't actually shared.
                        this.sendResult(callbackContext, true, "not_shared", null, null);
                    } else {
                        this.sendResult(callbackContext, true, "shared", ageLower, result.ageUpper());
                    }
                })
                .addOnFailureListener(exception -> this.sendError(callbackContext, exception));
        } catch (Throwable error) {
            this.sendError(callbackContext, error);
        }
    }

    /**
     * Send a success result to JavaScript.
     *
     * @param callbackContext The callback context used when calling back into JavaScript.
     * @param regulated Whether the user is in a region with age restrictions.
     * @param status Sharing status.
     * @param ageLower Lower bound of the age range.
     * @param ageUpper Upper bound of the age range.
     */
    private void sendResult(
        CallbackContext callbackContext,
        boolean regulated,
        String status,
        Integer ageLower,
        Integer ageUpper
    ) {
        try {
            JSONObject result = new JSONObject();

            result.put("regulated", regulated);
            result.put("status", status);
            result.put("ageLower", ageLower == null ? JSONObject.NULL : ageLower);
            result.put("ageUpper", ageUpper == null ? JSONObject.NULL : ageUpper);

            callbackContext.success(result);
        } catch (JSONException error) {
            this.sendError(callbackContext, error);
        }
    }

    /**
     * Send an error to JavaScript. Only the error code is sent.
     *
     * @param callbackContext The callback context used when calling back into JavaScript.
     * @param error Error.
     */
    private void sendError(CallbackContext callbackContext, Throwable error) {
        String code = "UNKNOWN";

        if (error instanceof AgeSignalsException) {
            code = this.getErrorCodeName(((AgeSignalsException) error).getErrorCode());
        }

        Log.w(TAG, "Failed to get the age range: " + code);

        try {
            callbackContext.error(new JSONObject().put("code", code));
        } catch (JSONException jsonError) {
            callbackContext.error(code);
        }
    }

    /**
     * Convert an Age Signals error code to a string.
     *
     * @param errorCode Error code.
     * @return Error code name.
     */
    private String getErrorCodeName(int errorCode) {
        switch (errorCode) {
            case AgeSignalsErrorCode.API_NOT_AVAILABLE:
                return "API_NOT_AVAILABLE";
            case AgeSignalsErrorCode.PLAY_STORE_NOT_FOUND:
                return "PLAY_STORE_NOT_FOUND";
            case AgeSignalsErrorCode.NETWORK_ERROR:
                return "NETWORK_ERROR";
            case AgeSignalsErrorCode.PLAY_SERVICES_NOT_FOUND:
                return "PLAY_SERVICES_NOT_FOUND";
            case AgeSignalsErrorCode.CANNOT_BIND_TO_SERVICE:
                return "CANNOT_BIND_TO_SERVICE";
            case AgeSignalsErrorCode.PLAY_STORE_VERSION_OUTDATED:
                return "PLAY_STORE_VERSION_OUTDATED";
            case AgeSignalsErrorCode.PLAY_SERVICES_VERSION_OUTDATED:
                return "PLAY_SERVICES_VERSION_OUTDATED";
            case AgeSignalsErrorCode.CLIENT_TRANSIENT_ERROR:
                return "CLIENT_TRANSIENT_ERROR";
            case AgeSignalsErrorCode.APP_NOT_OWNED:
                return "APP_NOT_OWNED";
            case AgeSignalsErrorCode.SDK_VERSION_OUTDATED:
                return "SDK_VERSION_OUTDATED";
            case AgeSignalsErrorCode.DEVICE_NOT_SUPPORTED:
                return "DEVICE_NOT_SUPPORTED";
            case AgeSignalsErrorCode.INTERNAL_ERROR:
                return "INTERNAL_ERROR";
            default:
                return "UNKNOWN";
        }
    }

}
