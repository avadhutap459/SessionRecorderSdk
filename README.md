## Integration sdk inside webapp

<script src="https://sessionReplay.sudlife.in/sdk/session-recorder.min.js"></script>

<script>
    window.addEventListener("load", async function () {

        try {

            await SessionRecorder.start({

                appName: "BAWC",

                sourceName: "BAWC",

                apiBaseUrl: "https://sessionReplay.sudlife.in"

            });

            console.log("Session recording started.");

            console.log(
                "Session ID:",
                SessionRecorder.getSessionId()
            );

        }
        catch (error) {

            console.error(
                "Session recorder failed to initialize.",
                error
            );
        }

    });
</script>






For another parent application
await SessionRecorder.start({

    appName: "CustomerPortal",

    sourceName: "CustomerPortal",

    apiBaseUrl: "https://sessionReplay.sudlife.in"

});
