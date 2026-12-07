class CloudStorageUI extends Framework.BaseSettings {
    static get id() { return "CloudStorageUI"; }
    static get title() { return "Cloud Sync"; }
    static get description() { return "Local-first backup to your own server"; }
    static get icon() { return "☁"; }

    constructor() {
        super();
        this.available = true;
        this.status = null;
    }

    createField(title, description, control) {
        const row = Framework.createElement("div", {
            style: "padding:12px 0;border-bottom:1px solid #383838;"
        });
        row.append(
            Framework.createElement("div", { textContent: title, style: "font-size:14px;font-weight:bold;margin-bottom:5px;" }),
            Framework.createElement("div", { textContent: description, style: "font-size:12px;color:#aaa;margin-bottom:9px;" }),
            control
        );
        return row;
    }

    createInput(value, type = "text") {
        return Framework.createElement("input", {
            type, value: value || "",
            style: "width:100%;max-width:560px;box-sizing:border-box;padding:9px;border:1px solid #555;border-radius:4px;background:#222;color:#fff;"
        });
    }

    createButton(label, callback) {
        const button = Framework.createElement("button", {
            type: "button", textContent: label,
            style: "padding:8px 14px;margin:10px 8px 0 0;border:1px solid #555;border-radius:5px;background:#303030;color:#fff;cursor:pointer;"
        });
        button.addEventListener("click", callback);
        return button;
    }

    async init() {
        // Do not read sync configuration or the durable sync queue at startup.
        this.status = null;
        this.available = true;
    }

    render() {
        const container = Framework.createElement("div", { style: "max-width:680px;" });
        const enabled = Framework.createElement("input", { type: "checkbox" });
        enabled.checked = Boolean(this.status?.enabled);
        const endpoint = this.createInput(this.status?.endpoint || "");
        const token = this.createInput("", "password");
        token.placeholder = "Leave blank to keep the saved token";
        const status = Framework.createElement("pre", {
            textContent: this.formatStatus(this.status),
            style: "white-space:pre-wrap;padding:10px;margin-top:16px;border:1px solid #444;border-radius:5px;color:#bbb;font-size:12px;"
        });
        const show = value => { status.textContent = value; };
        const refreshButton = this.createButton("Refresh Status", async () => {
            try {
                this.status = await Framework.CloudSync.getStatus();
                enabled.checked = Boolean(this.status?.enabled);
                endpoint.value = this.status?.endpoint || "";
                show(this.formatStatus(this.status));
            } catch (error) {
                show("Unable to load sync status: " + error.message);
            }
        });
        const save = async () => {
            const next = await Framework.CloudSync.configure({
                enabled: enabled.checked,
                endpoint: endpoint.value.trim(),
                token: token.value.trim()
            });
            this.status = next;
            show(this.formatStatus(next) + "\nSettings saved locally.");
        };
        const saveButton = this.createButton("Save Settings", async () => {
            try { await save(); }
            catch (error) { show("Unable to save: " + error.message); }
        });
        const testButton = this.createButton("Test Connection", async () => {
            try {
                await save();
                const result = await Framework.CloudSync.testConnection();
                show("Connection successful.\n" + JSON.stringify(result, null, 2));
            } catch (error) { show("Connection failed: " + error.message); }
        });
        const syncButton = this.createButton("Sync Now", async () => {
            try {
                await save();
                syncButton.disabled = true;
                syncButton.textContent = "Synchronizing...";
                const result = await Framework.CloudSync.syncNow();
                this.status = await Framework.CloudSync.getStatus();
                show("Sync completed.\nAcknowledged: " + result.acknowledged +
                    "\nPending: " + result.pending + "\nClient: " + this.status.clientId);
            } catch (error) {
                show("Sync failed. Local data and unacknowledged queue items were preserved.\n" + error.message);
            } finally {
                syncButton.disabled = false;
                syncButton.textContent = "Sync Now";
            }
        });

        container.append(
            Framework.createElement("div", {
                textContent: "AIH always saves locally first. Sync is one-way (this browser → your server). The server never overwrites local data. Settings, module preferences, credentials and temporary cache are never uploaded.",
                style: "padding:10px;border:1px solid #444;border-radius:5px;color:#ccc;font-size:12px;line-height:1.6;"
            }),
            this.createField("Enable Sync", "Changes remain queued locally while sync is disabled or offline.", enabled),
            this.createField("Server Base URL", "HTTPS base URL, for example https://your-domain.example/api/v1. AIH uses /health and /ingest.", endpoint),
            this.createField("Bearer Token (optional)", "Stored only in this browser's GM storage. Leave blank to keep the saved token; a new server may be configured without one.", token),
            refreshButton, saveButton, testButton, syncButton, status
        );
        return container;
    }

    formatStatus(status) {
        if (!status?.ready) return "Sync status has not been loaded. Use Refresh Status to read the saved configuration.";
        return "Enabled: " + status.enabled +
            "\nPending events: " + status.pending +
            "\nClient ID: " + status.clientId +
            "\nLast successful sync: " + (status.lastSyncAt || "Never") +
            "\nLast error: " + (status.lastError || "None");
    }
}
Framework.registerSettings("CloudStorageUI", CloudStorageUI);
