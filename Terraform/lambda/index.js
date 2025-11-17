const https = require("https");
const zlib = require("zlib");

exports.handler = async (event) => {
  if (!process.env.SPLUNK_HEC_URL || !process.env.SPLUNK_HEC_TOKEN) {
    console.error(
      "Missing SPLUNK_HEC_URL or SPLUNK_HEC_TOKEN environment variables."
    );
    throw new Error("Missing Splunk HEC configuration.");
  }

  try {
    const payload = Buffer.from(event.awslogs.data, "base64");
    const unzipped = zlib.gunzipSync(payload).toString("utf8");
    const json = JSON.parse(unzipped);

    const body = json.logEvents
      .map((log) =>
        JSON.stringify({
          event: log.message,
          sourcetype: "_json",
          source: json.logGroup,
          host: "lambda",
          index: "main",
        })
      )
      .join("\n");

    console.log("Sending JSON batch with length:", body.length);

    const options = {
      hostname: process.env.SPLUNK_HEC_URL,
      port: Number(process.env.SPLUNK_HEC_PORT) || 8088,
      path: "/services/collector/event",
      method: "POST",
      rejectUnauthorized: false,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Splunk ${process.env.SPLUNK_HEC_TOKEN}`,
        "Content-Length": Buffer.byteLength(body),
      },
    };

    await sendToSplunk(options, body);
    return `Successfully sent ${json.logEvents.length} logs to Splunk.`;
  } catch (err) {
    console.error("Error processing logs:", err);
    throw err;
  }
};

function sendToSplunk(options, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let response = "";
      res.on("data", (chunk) => (response += chunk));
      res.on("end", () => {
        try {
          const responseJson = JSON.parse(response);
          console.log("Splunk HEC response:", responseJson);

          if (res.statusCode !== 200) {
            return reject(
              new Error(
                `HEC responded with status ${res.statusCode}. Error Text: ${responseJson.text}`
              )
            );
          }
          resolve();
        } catch (parseError) {
          console.error("Could not parse Splunk response as JSON:", response);
          return reject(
            new Error(
              `HEC responded with status ${res.statusCode}. Non-JSON response received.`
            )
          );
        }
      });
    });

    req.on("error", (err) => {
      console.error("HTTP Request Error:", err);
      reject(err);
    });

    req.write(body);
    req.end();
  });
}
