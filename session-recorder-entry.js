
import { record } from '@rrweb/record';
import { encryptData, decryptData } from './aes-encryption.js';

(function (window) {

    "use strict";

    // ==================================================
    // PREVENT DUPLICATE SDK INITIALIZATION
    // ==================================================

    if (window.SessionRecorder) {
        return;
    }

    let activeRecorder = null;
    let startPromise = null;

    // ==================================================
    // DEFAULT CONFIGURATION
    // appName, sourceName and apiBaseUrl are supplied
    // by the parent application.
    // ==================================================

    const DEFAULT_CONFIG = {

        appName: "",
        sourceName: "",
        apiBaseUrl: "",

        createSessionEndpoint:
            "/api/session-capture/create-session",

        uploadChunkEndpoint:
            "/api/session-capture/chunks",

        uploadInterval: 5000,

        maxBatchSize: 100,

        sessionStorageKey:
            "rrweb-session-id",

        chunkStorageKey:
            "rrweb-chunk-number",

        maskAllInputs: true,

        blockSelector:
            ".replay-block, [data-replay-block]",

        ignoreSelector:
            ".replay-ignore, [data-replay-ignore]"
    };

    // ==================================================
    // START RECORDING
    // ==================================================

    async function start(config = {}) {

        if (activeRecorder) {
            return activeRecorder;
        }

        if (startPromise) {
            return await startPromise;
        }

        startPromise = initialize(config);

        try {
            return await startPromise;
        }
        finally {
            startPromise = null;
        }
    }

    // ==================================================
    // INITIALIZE
    // ==================================================

    async function initialize(config) {

        const settings = {
            ...DEFAULT_CONFIG,
            ...config
        };

        // ==================================================
        // VALIDATE PARENT APPLICATION CONFIGURATION
        // ==================================================

        if (!settings.appName ||
            !settings.appName.trim()) {

            throw new Error(
                "SessionRecorder: appName must be supplied by the parent application."
            );
        }

        if (!settings.sourceName ||
            !settings.sourceName.trim()) {

            throw new Error(
                "SessionRecorder: sourceName must be supplied by the parent application."
            );
        }

        if (!settings.apiBaseUrl ||
            !settings.apiBaseUrl.trim()) {

            throw new Error(
                "SessionRecorder: apiBaseUrl must be supplied by the parent application."
            );
        }

        settings.appName =
            settings.appName.trim();

        settings.sourceName =
            settings.sourceName.trim();

        settings.apiBaseUrl =
            settings.apiBaseUrl.trim().replace(/\/+$/, "");

        // Validate URL
        let apiUrl;

        try {
            apiUrl = new URL(settings.apiBaseUrl);
        }
        catch {
            throw new Error(
                "SessionRecorder: apiBaseUrl must be a valid absolute URL."
            );
        }

        if (apiUrl.protocol !== "https:" &&
            apiUrl.protocol !== "http:") {

            throw new Error(
                "SessionRecorder: apiBaseUrl must use HTTP or HTTPS."
            );
        }

        // ==================================================
        // STORAGE KEYS
        // ==================================================

        const sessionStorageKey =
            settings.sessionStorageKey;

        const chunkStorageKey =
            settings.chunkStorageKey;

        // ==================================================
        // SESSION ID
        // ==================================================

        let sessionId =
            sessionStorage.getItem(sessionStorageKey);

        // ==================================================
        // CHUNK NUMBER
        // ==================================================

        let chunkNumber = Number(
            sessionStorage.getItem(chunkStorageKey) || "0"
        );

        if (!Number.isSafeInteger(chunkNumber) ||
            chunkNumber < 0) {

            chunkNumber = 0;
        }

        // ==================================================
        // QUEUE
        // ==================================================

        let queue = [];

        let sending = false;

        let stopped = false;

        let stopRecording = null;

        let timer = null;

        // ==================================================
        // API URL
        // ==================================================

        function getApiUrl(endpoint) {

            if (/^https?:\/\//i.test(endpoint)) {
                return endpoint;
            }

            return settings.apiBaseUrl + endpoint;
        }

        // ==================================================
        // ENCRYPTED POST API
        // ==================================================

        async function postEncrypted(
            endpoint,
            payload
        ) {

            const encryptedData =
                await encryptData(
                    JSON.stringify(payload)
                );

            const response = await fetch(
                getApiUrl(endpoint),
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        sourceName:
                            settings.sourceName,

                        reqPayload:
                            encryptedData
                    })
                }
            );

            let result = null;

            try {
                result = await response.json();
            }
            catch {
                result = null;
            }

            if (!response.ok) {

                throw new Error(
                    result?.message ||
                    `API request failed: ${response.status}`
                );
            }

            return result;
        }

        // ==================================================
        // CREATE SESSION
        // ==================================================

        async function createSession() {

            const result = await postEncrypted(
                settings.createSessionEndpoint,
                {
                    appName: settings.appName
                }
            );

            if (!result?.success) {

                throw new Error(
                    result?.message ||
                    "Session creation failed."
                );
            }

            // ==============================================
            // DECRYPT RESPONSE
            // ==============================================

            const resPayload =
                result.resPayload;

            if (!resPayload) {

                throw new Error(
                    "Session creation response payload is missing."
                );
            }

            const decryptedData =
                await decryptData(resPayload);

            const response =
                JSON.parse(decryptedData);

            if (!response?.isSuccess ||
                !response?.sessionId) {

                throw new Error(
                    "Session creation response is invalid."
                );
            }

            sessionId =
                response.sessionId;

            // ==============================================
            // SAVE SESSION ID
            // ==============================================

            sessionStorage.setItem(
                sessionStorageKey,
                sessionId
            );

            sessionStorage.setItem(
                chunkStorageKey,
                "0"
            );

            chunkNumber = 0;

            return sessionId;
        }

        // ==================================================
        // ENSURE SESSION EXISTS
        // ==================================================

        if (!sessionId) {

            await createSession();
        }

        // ==================================================
        // FLUSH CHUNKS
        // ==================================================

        async function flush() {

            if (sending ||
                stopped ||
                queue.length === 0) {

                return;
            }

            sending = true;

            const batch = queue;

            queue = [];

            try {

                // ==========================================
                // PREPARE PAYLOAD
                // ==========================================

                const jsonPayload =
                    JSON.stringify({

                        appName:
                            settings.appName,

                        sessionId:
                            sessionId,

                        chunkNumber:
                            chunkNumber,

                        events:
                            batch
                    });

                // ==========================================
                // ENCRYPT
                // ==========================================

                const encryptedData =
                    await encryptData(jsonPayload);

                // ==========================================
                // UPLOAD CHUNK
                // ==========================================

                const response =
                    await fetch(
                        getApiUrl(
                            settings.uploadChunkEndpoint
                        ),
                        {
                            method: "POST",

                            headers: {
                                "Content-Type":
                                    "application/json"
                            },

                            body: JSON.stringify({

                                sourceName:
                                    settings.sourceName,

                                reqPayload:
                                    encryptedData
                            })
                        }
                    );

                if (!response.ok) {

                    throw new Error(
                        `Chunk upload failed: ${response.status}`
                    );
                }

                // ==========================================
                // UPDATE CHUNK NUMBER
                // ==========================================

                chunkNumber++;

                sessionStorage.setItem(
                    chunkStorageKey,
                    String(chunkNumber)
                );

            }
            catch (error) {

                // ==========================================
                // RETRY QUEUE
                // ==========================================

                queue =
                    batch.concat(queue);

                console.error(
                    "Session chunk upload failed.",
                    error
                );

            }
            finally {

                sending = false;
            }
        }

        // ==================================================
        // RRWEB RECORDING
        // ==================================================

        stopRecording = record({

            emit(event) {

                if (stopped) {
                    return;
                }

                queue.push(event);

                // ==========================================
                // UPLOAD WHEN BATCH SIZE REACHED
                // ==========================================

                if (queue.length >=
                    settings.maxBatchSize) {

                    void flush();
                }
            },

            // ==============================================
            // PRIVACY
            // ==============================================

            maskAllInputs:
                settings.maskAllInputs,

            blockSelector:
                settings.blockSelector,

            ignoreSelector:
                settings.ignoreSelector
        });

        // ==================================================
        // PERIODIC UPLOAD
        // ==================================================

        timer = setInterval(
            () => void flush(),
            settings.uploadInterval
        );

        // ==================================================
        // STOP RECORDING
        // ==================================================

        async function stop() {

            if (stopped) {
                return;
            }

            stopped = true;

            if (timer) {

                clearInterval(timer);

                timer = null;
            }

            stopRecording?.();

            // ==============================================
            // WAIT FOR ACTIVE UPLOAD
            // ==============================================

            while (sending) {

                await new Promise(
                    resolve => setTimeout(resolve, 100)
                );
            }

            // ==============================================
            // FINAL UPLOAD
            // ==============================================

            if (queue.length > 0) {

                const batch = queue;

                queue = [];

                sending = true;

                try {

                    const jsonPayload =
                        JSON.stringify({

                            appName:
                                settings.appName,

                            sessionId:
                                sessionId,

                            chunkNumber:
                                chunkNumber,

                            events:
                                batch
                        });

                    const encryptedData =
                        await encryptData(jsonPayload);

                    const response =
                        await fetch(
                            getApiUrl(
                                settings.uploadChunkEndpoint
                            ),
                            {
                                method: "POST",

                                headers: {
                                    "Content-Type":
                                        "application/json"
                                },

                                body: JSON.stringify({

                                    sourceName:
                                        settings.sourceName,

                                    reqPayload:
                                        encryptedData
                                })
                            }
                        );

                    if (!response.ok) {

                        throw new Error(
                            `Final chunk upload failed: ${response.status}`
                        );
                    }

                    chunkNumber++;

                    sessionStorage.setItem(
                        chunkStorageKey,
                        String(chunkNumber)
                    );

                }
                catch (error) {

                    queue =
                        batch.concat(queue);

                    console.error(
                        "Final chunk upload failed.",
                        error
                    );
                }
                finally {

                    sending = false;
                }
            }

            // ==============================================
            // CLEANUP
            // ==============================================

            activeRecorder = null;

            window.removeEventListener(
                "pagehide",
                pageHideHandler
            );
        }

        // ==================================================
        // PAGE HIDE
        // ==================================================

        function pageHideHandler() {

            if (timer) {

                clearInterval(timer);

                timer = null;
            }

            stopRecording?.();

            // Best-effort page exit upload
            void flush();
        }

        window.addEventListener(
            "pagehide",
            pageHideHandler,
            { once: true }
        );

        // ==================================================
        // RECORDER INSTANCE
        // ==================================================

        activeRecorder = {

            sessionId: sessionId,

            getSessionId: function () {
                return sessionId;
            },

            stop: stop
        };

        return activeRecorder;
    }

    // ==================================================
    // PUBLIC SDK
    // ==================================================

    window.SessionRecorder = {

        start: start,

        stop: async function () {

            if (activeRecorder) {

                await activeRecorder.stop();
            }
        },

        isRunning: function () {

            return activeRecorder !== null;
        },

        getSessionId: function () {

            return activeRecorder?.getSessionId() || null;
        }
    };

})(window);
