import QtQuick 6.5
import QtQuick.Controls 6.5
import QtQuick.Layouts 6.5

Rectangle {
    id: traitModalRoot
    anchors.fill: parent
    color: "#e6030712"
    visible: isOpen
    z: 9999

    // State properties
    property bool isOpen: false
    property string searchQuery: ""
    property string selectedCategory: "All"
    property int activeTab: 0 // 0 = Browse & Search, 1 = Create / Edit User Trait Form
    property var allTraitsList: []
    property var filteredTraitsList: []
    property var activeTraitIds: []
    property var migrationCandidates: []

    function updateFilteredTraits() {
        filteredTraitsList = getFilteredTraits();
    }

    onAllTraitsListChanged: updateFilteredTraits()
    onSearchQueryChanged: updateFilteredTraits()
    onSelectedCategoryChanged: updateFilteredTraits()

    // Custom trait creator / editor properties
    property string editingTraitId: ""
    property string formName: ""
    property string formCategory: "User Traits"
    property string formGroup: "user_custom_group"
    property string formIntensity: "medium"
    property string formDescription: ""
    property string formPrompt: ""
    property string formTags: ""

    // Signal emitted when traits are updated
    signal traitSelectionChanged(var activeIds)

    function openModal(initialCategory, initialQuery) {
        activeTab = 0;
        selectedCategory = initialCategory || "All";
        searchQuery = initialQuery || "";
        loadTraitsFromBackend();
        checkMigrationCandidates();
        updateFilteredTraits();
        isOpen = true;
        searchField.forceActiveFocus();
    }

    function closeModal() {
        isOpen = false;
        editingTraitId = "";
        activeTab = 0;
    }

    function checkMigrationCandidates() {
        if (typeof backend !== "undefined" && backend && backend.getPresetMigrationCandidatesJson) {
            try {
                var raw = backend.getPresetMigrationCandidatesJson();
                var list = JSON.parse(raw);
                migrationCandidates = Array.isArray(list) ? list : [];
            } catch(e) {
                console.error("Migration check error: " + e);
                migrationCandidates = [];
            }
        } else {
            migrationCandidates = [];
        }
    }

    function loadTraitsFromBackend() {
        if (typeof backend !== "undefined" && backend) {
            try {
                var raw = backend.getAllTraitsJson();
                var items = JSON.parse(raw);
                if (Array.isArray(items)) {
                    allTraitsList = items;
                } else {
                    allTraitsList = [];
                }
            } catch(e) {
                console.error("Traits load error: " + e);
                allTraitsList = [];
            }
        }
        updateFilteredTraits();
    }

    function isTraitActive(tid) {
        if (!activeTraitIds || !Array.isArray(activeTraitIds)) return false;
        return activeTraitIds.indexOf(tid) !== -1;
    }

    function toggleTrait(tid) {
        if (typeof backend !== "undefined" && backend) {
            try {
                var raw = backend.toggleTraitSelection(JSON.stringify(activeTraitIds), tid);
                var updated = JSON.parse(raw);
                activeTraitIds = updated;
                traitSelectionChanged(updated);
            } catch(e) {
                console.error("toggleTrait error: " + e);
            }
        } else {
            // Fallback local toggle
            var idx = activeTraitIds.indexOf(tid);
            var copy = activeTraitIds.slice();
            if (idx !== -1) {
                copy.splice(idx, 1);
            } else {
                copy.push(tid);
            }
            activeTraitIds = copy;
            traitSelectionChanged(copy);
        }
    }

    function clearAllTraits() {
        activeTraitIds = [];
        traitSelectionChanged([]);
    }

    function openCreateForm(existingData) {
        if (existingData) {
            editingTraitId = existingData.id || "";
            formName = existingData.name || "";
            formCategory = existingData.category || "User Traits";
            formGroup = existingData.group || "user_custom_group";
            formIntensity = existingData.intensity || "medium";
            formDescription = existingData.description || "";
            formPrompt = existingData.prompt || "";
            formTags = (existingData.tags && existingData.tags.join) ? existingData.tags.join(", ") : (existingData.tags || "");
        } else {
            editingTraitId = "";
            formName = searchQuery.length > 2 ? searchQuery.trim() : "";
            formCategory = "User Traits";
            formGroup = "user_group_" + Math.floor(Math.random() * 1000);
            formIntensity = "medium";
            formDescription = "";
            formPrompt = "POWER DYNAMIC & TRAIT: ...";
            formTags = "User Trait, Custom";
        }
        activeTab = 1;
    }

    function saveCustomTrait() {
        if (!formName.trim()) return;
        if (typeof backend !== "undefined" && backend) {
            var payload = {
                id: editingTraitId || "new",
                name: formName.trim(),
                category: formCategory.trim() || "User Traits",
                group: formGroup.trim() || "user_custom_group",
                intensity: formIntensity,
                description: formDescription.trim(),
                prompt: formPrompt.trim(),
                tags: formTags.split(",").map(function(s){ return s.trim(); }).filter(function(s){ return s.length > 0; }),
                is_user: true
            };
            var res = backend.saveUserTrait(JSON.stringify(payload));
            if (res) {
                loadTraitsFromBackend();
                activeTab = 0;
            }
        }
    }

    function deleteCustomTrait(tid) {
        if (typeof backend !== "undefined" && backend) {
            if (backend.deleteUserTrait(tid)) {
                // Also remove from active if selected
                if (isTraitActive(tid)) {
                    toggleTrait(tid);
                }
                loadTraitsFromBackend();
            }
        }
    }

    function reloadFromDisk() {
        if (typeof backend !== "undefined" && backend) {
            backend.reloadUserTraits();
            loadTraitsFromBackend();
        }
    }

    function getFilteredTraits() {
        var query = searchQuery.toLowerCase().trim();
        var cat = selectedCategory;
        var result = [];

        for (var i = 0; i < allTraitsList.length; i++) {
            var t = allTraitsList[i];
            if (!t) continue;

            // Category filter
            if (cat !== "All") {
                if (cat === "User Traits" && !t.is_user && t.category !== "User Traits") {
                    continue;
                } else if (cat !== "User Traits" && t.category !== cat) {
                    continue;
                }
            }

            // Text search query matching (name, description, tags, prompt, group)
            if (query.length > 0) {
                var nameMatch = (t.name || "").toLowerCase().indexOf(query) !== -1;
                var descMatch = (t.description || "").toLowerCase().indexOf(query) !== -1;
                var promptMatch = (t.prompt || "").toLowerCase().indexOf(query) !== -1;
                var groupMatch = (t.group || "").toLowerCase().indexOf(query) !== -1;
                var tagsMatch = false;
                if (t.tags && Array.isArray(t.tags)) {
                    for (var j = 0; j < t.tags.length; j++) {
                        if (String(t.tags[j]).toLowerCase().indexOf(query) !== -1) {
                            tagsMatch = true;
                            break;
                        }
                    }
                }
                if (!nameMatch && !descMatch && !promptMatch && !groupMatch && !tagsMatch) {
                    continue;
                }
            }

            result.push(t);
        }
        return result;
    }

    function getCategoryCount(catName) {
        var count = 0;
        for (var i = 0; i < allTraitsList.length; i++) {
            var t = allTraitsList[i];
            if (!t) continue;
            if (catName === "All") {
                count++;
            } else if (catName === "User Traits" && (t.is_user || t.category === "User Traits")) {
                count++;
            } else if (t.category === catName) {
                count++;
            }
        }
        return count;
    }

    function getTraitObj(tid) {
        for (var i = 0; i < allTraitsList.length; i++) {
            if (allTraitsList[i] && allTraitsList[i].id === tid) {
                return allTraitsList[i];
            }
        }
        return null;
    }

    // Modal Background Catcher
    MouseArea {
        anchors.fill: parent
        onClicked: traitModalRoot.closeModal()
    }

    // Main Modal Dialog Window
    Rectangle {
        id: dialogWindow
        anchors.centerIn: parent
        width: Math.min(1080, parent.width - 40)
        height: Math.min(780, parent.height - 40)
        radius: 12
        color: "#0f172a"
        border.color: "#38bdf8"
        border.width: 1
        clip: true

        // Consume click events inside window
        MouseArea {
            anchors.fill: parent
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 16
            spacing: 12

            // ==========================================
            // HEADER BAR
            // ==========================================
            RowLayout {
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                spacing: 10

                Text {
                    text: "⚡"
                    font.pixelSize: 22
                }

                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.preferredWidth: 0
                    spacing: 2
                    Text {
                        text: "Universal Character Trait System"
                        font.bold: true
                        font.pixelSize: 16
                        color: "#f8fafc"
                    }
                    Text {
                        Layout.fillWidth: true
                        Layout.preferredWidth: 0
                        wrapMode: Text.WordWrap
                        text: "Search and toggle character archetypes, kinks, romance tropes, habits & power dynamics. Conflicting traits in the same group are mutually exclusive."
                        font.pixelSize: 11
                        color: "#94a3b8"
                    }
                }

                Item { Layout.fillWidth: true }

                // Reload from ../data button
                Button {
                    text: "🔄 Reload ../data"
                    font.pixelSize: 11
                    background: Rectangle {
                        radius: 6
                        color: parent.hovered ? "#0c4a6e" : "#082f49"
                        border.color: "#38bdf8"
                        border.width: 1
                    }
                    contentItem: Text {
                        text: parent.text
                        font.pixelSize: 11
                        font.bold: true
                        color: "#38bdf8"
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                    }
                    onClicked: traitModalRoot.reloadFromDisk()
                }

                // Add Custom User Trait Button
                Button {
                    text: activeTab === 1 ? "📋 Back to Traits" : "✏️ + New User Trait"
                    font.pixelSize: 11
                    background: Rectangle {
                        radius: 6
                        color: parent.hovered ? "#065f46" : "#064e3b"
                        border.color: "#10b981"
                        border.width: 1
                    }
                    contentItem: Text {
                        text: parent.text
                        font.pixelSize: 11
                        font.bold: true
                        color: "#a7f3d0"
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                    }
                    onClicked: {
                        if (activeTab === 1) {
                            activeTab = 0;
                        } else {
                            openCreateForm(null);
                        }
                    }
                }

                // Close Button
                Rectangle {
                    width: 28
                    height: 28
                    radius: 14
                    color: closeArea.containsMouse ? "#ef4444" : "#1e293b"
                    border.color: "#334155"
                    border.width: 1

                    Text {
                        anchors.centerIn: parent
                        text: "✕"
                        font.bold: true
                        font.pixelSize: 12
                        color: "#ffffff"
                    }

                    MouseArea {
                        id: closeArea
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: traitModalRoot.closeModal()
                    }
                }
            }

            // ==========================================
            // ACTIVE TRAITS STATUS BAR
            // ==========================================
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                height: 40
                radius: 8
                color: "#1e293b"
                border.color: activeTraitIds.length > 0 ? "#a855f7" : "#334155"
                border.width: 1

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 10
                    anchors.rightMargin: 10
                    spacing: 8

                    Text {
                        text: "Active Traits (" + activeTraitIds.length + "):"
                        font.bold: true
                        font.pixelSize: 11
                        color: activeTraitIds.length > 0 ? "#c084fc" : "#64748b"
                    }

                    // Horizontal list of active trait chips
                    Flickable {
                        Layout.fillWidth: true
                        Layout.preferredWidth: 0
                        implicitWidth: 0
                        Layout.fillHeight: true
                        contentWidth: activeChipsRow.width
                        clip: true
                        boundsBehavior: Flickable.StopAtBounds

                        Row {
                            id: activeChipsRow
                            spacing: 6
                            anchors.verticalCenter: parent.verticalCenter

                            Repeater {
                                model: activeTraitIds

                                Rectangle {
                                    height: 24
                                    radius: 12
                                    color: "#581c87"
                                    border.color: "#c084fc"
                                    border.width: 1
                                    width: chipRow.width + 12

                                    RowLayout {
                                        id: chipRow
                                        anchors.centerIn: parent
                                        spacing: 4

                                        Text {
                                            text: {
                                                var obj = getTraitObj(modelData);
                                                return obj ? obj.name : modelData;
                                            }
                                            font.pixelSize: 10
                                            font.bold: true
                                            color: "#ffffff"
                                        }

                                        Text {
                                            text: "✕"
                                            font.pixelSize: 9
                                            font.bold: true
                                            color: "#fca5a5"

                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: traitModalRoot.toggleTrait(modelData)
                                            }
                                        }
                                    }
                                }
                            }

                            Text {
                                visible: activeTraitIds.length === 0
                                text: "None active (Select traits below to enforce dynamics in generation)"
                                font.pixelSize: 11
                                color: "#64748b"
                                anchors.verticalCenter: parent.verticalCenter
                            }
                        }
                    }

                    // Clear All / Turn Off Button
                    Button {
                        visible: activeTraitIds.length > 0
                        text: "🚫 Clear All (Off)"
                        font.pixelSize: 10
                        background: Rectangle {
                            radius: 4
                            color: parent.hovered ? "#7f1d1d" : "#450a0a"
                            border.color: "#ef4444"
                            border.width: 1
                        }
                        contentItem: Text {
                            text: parent.text
                            font.pixelSize: 10
                            font.bold: true
                            color: "#fca5a5"
                            horizontalAlignment: Text.AlignHCenter
                            verticalAlignment: Text.AlignVCenter
                        }
                        onClicked: traitModalRoot.clearAllTraits()
                    }
                }
            }

            // ==========================================
            // TAB 0: SEARCH & TRAITS DISCOVERY
            // ==========================================
            ColumnLayout {
                visible: activeTab === 0
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                Layout.fillHeight: activeTab === 0
                Layout.preferredHeight: activeTab === 0 ? -1 : 0
                spacing: 10

                // Migration Banner (Appears if presets contain custom traits differing from defaults)
                Repeater {
                    model: migrationCandidates

                    Rectangle {
                        Layout.fillWidth: true
                        implicitHeight: bannerRow.implicitHeight + 16
                        radius: 8
                        color: "#2e1065"
                        border.color: "#c084fc"
                        border.width: 1

                        RowLayout {
                            id: bannerRow
                            anchors.fill: parent
                            anchors.leftMargin: 12
                            anchors.rightMargin: 12
                            anchors.topMargin: 8
                            anchors.bottomMargin: 8
                            spacing: 10

                            Text {
                                text: "📥"
                                font.pixelSize: 18
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                Text {
                                    text: "Legacy Preset Custom Prompts: '" + (modelData.preset_name || modelData.preset_id) + "'"
                                    font.pixelSize: 12
                                    font.bold: true
                                    color: "#f3e8ff"
                                }

                                Text {
                                    text: "Contains " + (modelData.unique_tiers ? modelData.unique_tiers.length : 0) + " custom dynamic prompt(s) differing from baseline. Migrate to traits.json to make them searchable and configurable."
                                    font.pixelSize: 10
                                    color: "#d8b4fe"
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }
                            }

                            // Migrate Button
                            Button {
                                text: "✨ Migrate to traits.json"
                                font.pixelSize: 11
                                background: Rectangle {
                                    radius: 6
                                    color: parent.hovered ? "#9333ea" : "#7e22ce"
                                    border.color: "#c084fc"
                                    border.width: 1
                                }
                                contentItem: Text {
                                    text: parent.text
                                    font.pixelSize: 11
                                    font.bold: true
                                    color: "#ffffff"
                                    horizontalAlignment: Text.AlignHCenter
                                    verticalAlignment: Text.AlignVCenter
                                }
                                onClicked: {
                                    if (typeof backend !== "undefined" && backend) {
                                        backend.migratePresetTraits(modelData.preset_id);
                                        loadTraitsFromBackend();
                                        checkMigrationCandidates();
                                    }
                                }
                            }

                            // Dismiss & Clean Button
                            Button {
                                text: "Dismiss & Clean"
                                font.pixelSize: 11
                                background: Rectangle {
                                    radius: 6
                                    color: parent.hovered ? "#475569" : "#334155"
                                    border.color: "#64748b"
                                    border.width: 1
                                }
                                contentItem: Text {
                                    text: parent.text
                                    font.pixelSize: 11
                                    color: "#cbd5e1"
                                    horizontalAlignment: Text.AlignHCenter
                                    verticalAlignment: Text.AlignVCenter
                                }
                                onClicked: {
                                    if (typeof backend !== "undefined" && backend) {
                                        backend.cleanPresetTraits(modelData.preset_id);
                                        checkMigrationCandidates();
                                    }
                                }
                            }
                        }
                    }
                }

                // Search Bar Row
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 8

                    Rectangle {
                        Layout.fillWidth: true
                        height: 38
                        radius: 8
                        color: "#020617"
                        border.color: searchField.activeFocus ? "#38bdf8" : "#334155"
                        border.width: 1

                        RowLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 10
                            anchors.rightMargin: 10
                            spacing: 8

                            Text {
                                text: "🔍"
                                font.pixelSize: 13
                                color: "#94a3b8"
                            }

                            TextField {
                                id: searchField
                                Layout.fillWidth: true
                                placeholderText: "Search traits by keyword (e.g. spanking, shibari, collar, rules, praise, brat, bedtime)..."
                                text: searchQuery
                                color: "#ffffff"
                                placeholderTextColor: "#64748b"
                                font.pixelSize: 12
                                background: Item {}
                                onTextChanged: searchQuery = text
                            }

                            Button {
                                visible: searchField.text.length > 0
                                text: "✕"
                                flat: true
                                font.pixelSize: 11
                                onClicked: searchField.text = ""
                            }
                        }
                    }
                }

                // Category Filter Tabs Row
                Flickable {
                    Layout.fillWidth: true
                    Layout.preferredWidth: 0
                    implicitWidth: 0
                    height: 32
                    contentWidth: catRow.width
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Row {
                        id: catRow
                        spacing: 6

                        Repeater {
                            model: [
                                { id: "All", label: "🌟 All" },
                                { id: "Personality & Archetypes", label: "🎭 Archetypes" },
                                { id: "Romance & Tropes", label: "💖 Romance & Tropes" },
                                { id: "Quirks & Flaws", label: "🧩 Quirks & Flaws" },
                                { id: "Correction & Discipline", label: "⚖️ Correction" },
                                { id: "BDSM & Bondage", label: "⛓️ BDSM & Bondage" },
                                { id: "Protocols & Ownership", label: "👑 Protocols & Ownership" },
                                { id: "Sensory & Psychological", label: "👁️ Sensory & Psych" },
                                { id: "Brat & Dynamics", label: "🔥 Brat & Dynamics" },
                                { id: "Caretaking & Aftercare", label: "🌸 Caretaking & Aftercare" },
                                { id: "User Traits", label: "✏️ User Traits (../data)" }
                            ]

                            Rectangle {
                                height: 28
                                radius: 6
                                width: catBtnRow.width + 16
                                color: selectedCategory === modelData.id ? "#0284c7" : "#1e293b"
                                border.color: selectedCategory === modelData.id ? "#38bdf8" : "#334155"
                                border.width: 1

                                RowLayout {
                                    id: catBtnRow
                                    anchors.centerIn: parent
                                    spacing: 4

                                    Text {
                                        text: modelData.label
                                        font.pixelSize: 10
                                        font.bold: selectedCategory === modelData.id
                                        color: selectedCategory === modelData.id ? "#ffffff" : "#94a3b8"
                                    }

                                    Rectangle {
                                        height: 14
                                        radius: 7
                                        width: countText.width + 8
                                        color: selectedCategory === modelData.id ? "#0369a1" : "#0f172a"

                                        Text {
                                            id: countText
                                            anchors.centerIn: parent
                                            text: getCategoryCount(modelData.id)
                                            font.pixelSize: 8
                                            font.bold: true
                                            color: selectedCategory === modelData.id ? "#ffffff" : "#64748b"
                                        }
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: selectedCategory = modelData.id
                                }
                            }
                        }
                    }
                }

                // Traits Cards Scrollable List
                ListView {
                    id: traitsListView
                    Layout.fillWidth: true
                    Layout.preferredWidth: 0
                    Layout.fillHeight: true
                    clip: true
                    spacing: 8
                    model: filteredTraitsList
                    boundsBehavior: Flickable.StopAtBounds

                    ScrollBar.vertical: ScrollBar {
                        policy: ScrollBar.AsNeeded
                        active: true
                    }

                    delegate: Rectangle {
                        id: traitCard
                        width: traitsListView.width - (traitsListView.ScrollBar.vertical.visible ? 14 : 0)
                        height: cardCol.height + 20
                        radius: 8
                        color: isTraitActive(modelData.id) ? "#1e1b4b" : "#090d16"
                        border.color: isTraitActive(modelData.id) ? "#a855f7" : "#1e293b"
                        border.width: isTraitActive(modelData.id) ? 2 : 1

                        // Collapsed by default. The flag lives only on this delegate and is
                        // never persisted, so every card is always born collapsed.
                        property bool expanded: false

                        // Left status indicator bar
                        Rectangle {
                            width: 4
                            height: parent.height - 12
                            radius: 2
                            anchors.left: parent.left
                            anchors.leftMargin: 4
                            anchors.verticalCenter: parent.verticalCenter
                            color: isTraitActive(modelData.id) ? "#10b981" : (modelData.intensity === "heavy" ? "#ef4444" : (modelData.intensity === "medium" ? "#c084fc" : "#38bdf8"))
                        }

                        Column {
                            id: cardCol
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.top: parent.top
                            anchors.leftMargin: 16
                            anchors.rightMargin: 16
                            anchors.topMargin: 10
                            spacing: 6

                            // Card Title Row: name + actions (badges moved to their own
                            // wrapping row below so they can never overflow the card)
                            RowLayout {
                                width: parent.width
                                spacing: 8

                                Text {
                                    Layout.fillWidth: true
                                    Layout.preferredWidth: 0
                                    text: modelData.name || modelData.id
                                    font.bold: true
                                    font.pixelSize: 13
                                    color: isTraitActive(modelData.id) ? "#f1f5f9" : "#e2e8f0"
                                    elide: Text.ElideRight
                                }

                                // User trait action buttons (Edit, Delete)
                                Button {
                                    visible: !!modelData.is_user
                                    text: "✏️ Edit"
                                    font.pixelSize: 9
                                    onClicked: traitModalRoot.openCreateForm(modelData)
                                }

                                Button {
                                    visible: !!modelData.is_user
                                    text: "🗑️"
                                    font.pixelSize: 9
                                    onClicked: traitModalRoot.deleteCustomTrait(modelData.id)
                                }

                                // Primary Toggle Button
                                Rectangle {
                                    width: 80
                                    height: 26
                                    radius: 6
                                    color: isTraitActive(modelData.id) ? "#10b981" : "#1e293b"
                                    border.color: isTraitActive(modelData.id) ? "#34d399" : "#475569"
                                    border.width: 1

                                    Text {
                                        anchors.centerIn: parent
                                        text: isTraitActive(modelData.id) ? "✓ ACTIVE" : "+ SELECT"
                                        font.pixelSize: 9
                                        font.bold: true
                                        color: isTraitActive(modelData.id) ? "#ffffff" : "#cbd5e1"
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: traitModalRoot.toggleTrait(modelData.id)
                                    }
                                }

                                // Expand / Collapse toggle (details hidden by default)
                                Rectangle {
                                    width: 64
                                    height: 26
                                    radius: 6
                                    color: traitCard.expanded ? "#1e293b" : "#0f172a"
                                    border.color: expandDetailsArea.containsMouse ? "#38bdf8" : "#334155"
                                    border.width: 1

                                    Text {
                                        anchors.centerIn: parent
                                        text: traitCard.expanded ? "▾ Less" : "▸ Details"
                                        font.pixelSize: 9
                                        font.bold: true
                                        color: expandDetailsArea.containsMouse ? "#38bdf8" : "#94a3b8"
                                    }

                                    MouseArea {
                                        id: expandDetailsArea
                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: traitCard.expanded = !traitCard.expanded
                                    }
                                }
                            }

                            // Badges Row: flows and wraps inside the card instead of
                            // squeezing/overflowing the title row
                            Flow {
                                id: badgeFlow
                                width: parent.width
                                spacing: 4
                                clip: true

                                // Category Badge
                                Rectangle {
                                    height: 18
                                    radius: 4
                                    color: "#1e293b"
                                    width: Math.min(catBadgeText.implicitWidth + 10, badgeFlow.width)
                                    Text {
                                        id: catBadgeText
                                        anchors.verticalCenter: parent.verticalCenter
                                        anchors.left: parent.left
                                        anchors.leftMargin: 5
                                        width: parent.width - 10
                                        text: modelData.category || "Trait"
                                        font.pixelSize: 9
                                        color: "#94a3b8"
                                        elide: Text.ElideRight
                                    }
                                }

                                // Intensity Badge
                                Rectangle {
                                    height: 18
                                    radius: 4
                                    width: intBadgeText.implicitWidth + 10
                                    color: {
                                        if (modelData.intensity === "heavy") return "#7f1d1d";
                                        if (modelData.intensity === "medium") return "#581c87";
                                        return "#064e3b";
                                    }
                                    Text {
                                        id: intBadgeText
                                        anchors.centerIn: parent
                                        text: (modelData.intensity ? modelData.intensity.toUpperCase() : "MILD")
                                        font.pixelSize: 8
                                        font.bold: true
                                        color: {
                                            if (modelData.intensity === "heavy") return "#fca5a5";
                                            if (modelData.intensity === "medium") return "#d8b4fe";
                                            return "#a7f3d0";
                                        }
                                    }
                                }

                                // Mutual Exclusivity Group Pill (elides long group ids)
                                Rectangle {
                                    visible: !!modelData.group
                                    height: 18
                                    radius: 4
                                    color: "#0f172a"
                                    border.color: "#334155"
                                    border.width: 1
                                    width: Math.min(groupBadgeText.implicitWidth + 10, Math.max(140, badgeFlow.width * 0.7))
                                    Text {
                                        id: groupBadgeText
                                        anchors.verticalCenter: parent.verticalCenter
                                        anchors.left: parent.left
                                        anchors.leftMargin: 5
                                        width: parent.width - 10
                                        text: "🔄 Exclusive: " + (modelData.group || "")
                                        font.pixelSize: 8
                                        color: "#38bdf8"
                                        elide: Text.ElideRight
                                    }
                                }
                            }

                            // Trait Description (2 lines when collapsed, full when expanded)
                            Text {
                                width: parent.width
                                text: modelData.description || ""
                                visible: text.length > 0
                                font.pixelSize: 11
                                color: "#cbd5e1"
                                wrapMode: Text.WordWrap
                                // Large sentinel = unlimited lines; keeps one binding instead of two items
                                maximumLineCount: traitCard.expanded ? 100000 : 2
                                elide: Text.ElideRight
                                clip: true
                            }

                            // Collapsed Prompt Strip: one elided line so a massive user trait
                            // never eats the whole scroll view
                            Rectangle {
                                visible: !traitCard.expanded
                                width: parent.width
                                height: 24
                                radius: 6
                                color: "#020617"
                                border.color: "#1e293b"
                                border.width: 1

                                Text {
                                    anchors.fill: parent
                                    anchors.leftMargin: 8
                                    anchors.rightMargin: 8
                                    verticalAlignment: Text.AlignVCenter
                                    text: "📝 " + (modelData.prompt || "No prompt specified.")
                                    font.pixelSize: 10
                                    font.family: "Monospace"
                                    color: "#94a3b8"
                                    maximumLineCount: 1
                                    elide: Text.ElideRight
                                }
                            }

                            // Injected Prompt Guidance Preview Box (expanded only)
                            Rectangle {
                                visible: traitCard.expanded
                                width: parent.width
                                height: promptPreviewText.paintedHeight + 14
                                radius: 6
                                color: "#020617"
                                border.color: "#1e293b"
                                border.width: 1

                                Text {
                                    id: promptPreviewText
                                    x: 8
                                    y: 7
                                    width: parent.width - 16
                                    text: "📝 Prompt Addition:\n" + (modelData.prompt || "No prompt specified.")
                                    font.pixelSize: 10
                                    font.family: "Monospace"
                                    color: "#94a3b8"
                                    wrapMode: Text.WordWrap
                                }
                            }

                            // Tags Row (first 5 tags when collapsed, all of them when expanded)
                            Row {
                                spacing: 4
                                clip: true
                                visible: modelData.tags && modelData.tags.length > 0
                                Repeater {
                                    model: {
                                        var tags = modelData.tags || [];
                                        if (traitCard.expanded || tags.length <= 5) return tags;
                                        return tags.slice(0, 5);
                                    }
                                    Rectangle {
                                        height: 16
                                        radius: 3
                                        color: "#1e293b"
                                        width: tagText.width + 8
                                        Text {
                                            id: tagText
                                            anchors.centerIn: parent
                                            text: modelData
                                            font.pixelSize: 8
                                            color: "#64748b"
                                        }
                                    }
                                }

                                // "+N" overflow pill for the hidden tags
                                Rectangle {
                                    visible: !traitCard.expanded && modelData.tags && modelData.tags.length > 5
                                    height: 16
                                    radius: 3
                                    color: "#1e293b"
                                    border.color: "#334155"
                                    border.width: 1
                                    width: moreTagText.implicitWidth + 8
                                    Text {
                                        id: moreTagText
                                        anchors.centerIn: parent
                                        text: "+" + (modelData.tags.length - 5)
                                        font.pixelSize: 8
                                        font.bold: true
                                        color: "#64748b"
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // ==========================================
            // TAB 1: CREATE / EDIT USER TRAIT FORM (PERSISTS TO ../data/user_traits.json)
            // ==========================================
            ColumnLayout {
                visible: activeTab === 1
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                Layout.fillHeight: activeTab === 1
                Layout.preferredHeight: activeTab === 1 ? -1 : 0
                spacing: 10

                Text {
                    text: editingTraitId ? "✏️ Edit Custom Trait in ../data/ideagen/traits.json" : "✨ Create New Custom Trait for ../data/ideagen/traits.json"
                    font.bold: true
                    font.pixelSize: 14
                    color: "#38bdf8"
                }

                ScrollView {
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    clip: true

                    ColumnLayout {
                        width: parent.width - 20
                        spacing: 10

                        // Trait Name & Group
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 10

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 4
                                Text { text: "Trait Name / Title"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                                TextField {
                                    Layout.fillWidth: true
                                    placeholderText: "e.g. Whispered Bedtime Accountability"
                                    text: formName
                                    color: "#ffffff"
                                    onTextChanged: formName = text
                                }
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 4
                                Text { text: "Mutual Exclusion Group"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                                TextField {
                                    Layout.fillWidth: true
                                    placeholderText: "e.g. correction_severity, bondage_type, or custom_group"
                                    text: formGroup
                                    color: "#ffffff"
                                    onTextChanged: formGroup = text
                                }
                            }
                        }

                        // Category & Intensity Row
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 10

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 4
                                Text { text: "Category"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                                TextField {
                                    Layout.fillWidth: true
                                    text: formCategory
                                    color: "#ffffff"
                                    onTextChanged: formCategory = text
                                }
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 4
                                Text { text: "Intensity Tier"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                                ComboBox {
                                    Layout.fillWidth: true
                                    model: ["mild", "medium", "heavy"]
                                    currentIndex: model.indexOf(formIntensity) !== -1 ? model.indexOf(formIntensity) : 1
                                    onCurrentTextChanged: formIntensity = currentText
                                }
                            }
                        }

                        // Description Field
                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 4
                            Text { text: "Description (Overview of dynamic)"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                            TextArea {
                                Layout.fillWidth: true
                                height: 60
                                placeholderText: "Brief summary of what happens in this power dynamic..."
                                text: formDescription
                                color: "#ffffff"
                                wrapMode: Text.WordWrap
                                onTextChanged: formDescription = text
                            }
                        }

                        // Prompt Addition Field
                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 4
                            Text { text: "Injected Prompt Guidance (LLM Directives)"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                            TextArea {
                                Layout.fillWidth: true
                                height: 90
                                placeholderText: "POWER DYNAMIC & RULES: Detailed directives injected into LLM character generator prompt..."
                                text: formPrompt
                                color: "#ffffff"
                                wrapMode: Text.WordWrap
                                onTextChanged: formPrompt = text
                            }
                        }

                        // Tags Field
                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 4
                            Text { text: "Tags (Comma-separated)"; font.pixelSize: 11; font.bold: true; color: "#cbd5e1" }
                            TextField {
                                Layout.fillWidth: true
                                placeholderText: "e.g. Domestic, Cozy, Spanking, Rules"
                                text: formTags
                                color: "#ffffff"
                                onTextChanged: formTags = text
                            }
                        }

                        // Form Action Buttons
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 10

                            Button {
                                text: "Cancel"
                                onClicked: activeTab = 0
                            }

                            Item { Layout.fillWidth: true }

                            Button {
                                text: "💾 Save to ../data/ideagen/traits.json"
                                font.bold: true
                                background: Rectangle {
                                    radius: 6
                                    color: "#059669"
                                }
                                contentItem: Text {
                                    text: parent.text
                                    font.bold: true
                                    color: "#ffffff"
                                    horizontalAlignment: Text.AlignHCenter
                                    verticalAlignment: Text.AlignVCenter
                                }
                                onClicked: traitModalRoot.saveCustomTrait()
                            }
                        }
                    }
                }
            }

            // ==========================================
            // FOOTER ACTIONS
            // ==========================================
            RowLayout {
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                spacing: 10

                Text {
                    Layout.fillWidth: true
                    Layout.preferredWidth: 0
                    wrapMode: Text.WordWrap
                    text: "Mutual Exclusivity: Selecting a trait automatically deselects other traits in the same group."
                    font.pixelSize: 10
                    color: "#64748b"
                }

                Button {
                    text: "Done / Apply"
                    font.bold: true
                    background: Rectangle {
                        radius: 6
                        color: "#2563eb"
                    }
                    contentItem: Text {
                        text: parent.text
                        font.bold: true
                        color: "#ffffff"
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                    }
                    onClicked: traitModalRoot.closeModal()
                }
            }
        }
    }

    Connections {
        target: typeof backend !== "undefined" ? backend : null
        ignoreUnknownSignals: true
        function onPromptPresetsChanged() {
            traitModalRoot.checkMigrationCandidates();
        }
        function onTraitsUpdated() {
            traitModalRoot.loadTraitsFromBackend();
            traitModalRoot.checkMigrationCandidates();
        }
    }

    Component.onCompleted: {
        loadTraitsFromBackend();
        checkMigrationCandidates();
    }
}
