const { directions, services, stops, stop_segs, trip_info } = window.perfData;

document.querySelectorAll("#panes > *").forEach(el => el.addEventListener("dblclick", ev => {
    if (narrowMediaQuery.matches) {
        return;
    }
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const wasEnlarged = el.classList.contains("enlarged");
    document.querySelectorAll("#panes > *").forEach(e => e.classList.remove("enlarged"));
    if (!wasEnlarged) {
        el.classList.add("enlarged");
    }
}));

const narrowMediaQuery = window.matchMedia("(max-width: 839.98px)");
new ResizeObserver(() => map.invalidateSize()).observe(document.getElementById("map"));
new ResizeObserver(() => chartFn?.()).observe(document.getElementById("chart"));
new ResizeObserver(() => grid?.resize() && grid?.draw()).observe(document.getElementById("table"));

const dagEl = document.getElementById("dag"); 
new ResizeObserver(() => { // Fix for iOS SVG element height bug
    if (narrowMediaQuery.matches) {
        const width = dagEl.getBoundingClientRect().width;
        dagEl.style.setProperty("height", width + "px", "important");
        dagEl.style.setProperty("min-height", width + "px", "important");
    } else {
        dagEl.style.removeProperty("height");
        dagEl.style.removeProperty("min-height");
    }
}).observe(dagEl);

const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const mapState = JSON.parse(localStorage.getItem("mapState") || "{}");
const isRetina = L.Browser.retina;
const baseMaps = {
    "WT Tiles Day": L.tileLayer(`https://trn-maps.winnipeg.ca/day${isRetina ? "@2x" : ""}/{z}/{x}/{y}.png`, {
        attribution,
        maxNativeZoom: 19,
        maxZoom: 22,
        tileSize: isRetina ? 128 : 256,
        zoomOffset: isRetina ? 1 : 0,
        detectRetina: false
    }),
    "WT Tiles Night": L.tileLayer(`https://trn-maps.winnipeg.ca/night${isRetina ? "@2x" : ""}/{z}/{x}/{y}.png`, {
        attribution,
        maxNativeZoom: 19,
        maxZoom: 22,
        tileSize: isRetina ? 128 : 256,
        zoomOffset: isRetina ? 1 : 0,
        detectRetina: false
    }),
    "OSM Standard": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution,
        maxNativeZoom: 19,
        maxZoom: 22
    }),
    "ÖPNVKarte": L.tileLayer("https://tile.memomaps.de/tilegen/{z}/{x}/{y}.png", {
        attribution,
        maxNativeZoom: 18,
        maxZoom: 22
    })
};

const map = L.map("map", {
    fadeAnimation: false,
    markerZoomAnimation: false,
    layers: [baseMaps[mapState.baseLayer] || baseMaps["WT Tiles Day"]]
});

L.control.layers(baseMaps).addTo(map);
map.on("baselayerchange", (e) => {
    localStorage.setItem("mapState", JSON.stringify(Object.assign(mapState, {
        baseLayer: e.name
    })));
});

if (mapState.center && mapState.zoom) {
    map.setView(mapState.center, mapState.zoom);
} else {
    map.fitBounds([[49.71, -97.35], [50.00, -96.95]]);
}

map.on("moveend", () => {
    localStorage.setItem("mapState", JSON.stringify(Object.assign(mapState, {
        center: map.getCenter(),
        zoom: map.getZoom()
    })));
});

function markerClusterGroup() {
    return new L.markerClusterGroup({
        maxClusterRadius: (zoom) => {
            if (zoom >= 15) {
                return 0; // Disable clustering at zoom level >= 15, except if markers have the same exact coordinates
            }
            return 50;
        },
    });
}

const allStops = markerClusterGroup();
const selectedStops = markerClusterGroup().addTo(map);
let firstStopMarker, secondStopMarker;

function stopMarker(stopId, fnName = null, dirs = []) {
    const [stopName, lat, lng] = stops[stopId];
    const realStopId = stopId % 100000; // Remove the duplicate stop ID prefix
    const stopDirs = new Set(), stopServs = new Set();
    dirs.forEach(dir => {
        stopDirs.add(formatDir(dir));
        stopServs.add(Math.floor(dir / directions.length));
    });
    return new L.marker([lat, lng]).bindPopup(
        `<b>${stopName}</b><p></p>Stop ID: <a href="https://winnipegtransit.com/stops/${realStopId}" target="_blank" rel="noopener noreferrer">${stopId}</a>` +
        (dirs.length > 0 ? `<p></p>Services: ${services.filter((_, i) => stopServs.has(i)).join(", ")}` : "") +
        (dirs.length > 0 ? `<p></p>Directions:<p></p><ul><li>${[...stopDirs].sort().join("</li><li>")}</li></ul>` : "") +
        (fnName ? `<p></p><p></p><button onclick="${fnName}('${stopId}')">Select this stop</button>` : "")
    );
}

const firstStopIds = new Set(Object.keys(stop_segs));
const fromStops = Object.fromEntries(Object.entries(stops).filter(([stopId]) => firstStopIds.has(stopId)));
const dirsPerStop = Object.fromEntries(Object.keys(fromStops).map((stopId) => [
    stopId,
    [...new Set(Object.values(stop_segs[stopId]).flatMap(Object.keys))]
]));
allStops.addLayers(Object.keys(fromStops).map(stopId => stopMarker(stopId, "selectFirstStop", dirsPerStop[stopId])));

const dayOffset = 1483228800000; // 2017-01-01
const daySet = new Set();
Object.values(stop_segs).forEach(tos => Object.values(tos).forEach(dirs => Object.values(dirs).forEach(segs => Object.keys(segs).forEach(day => {
    daySet.add(day);
}))));
const minDay = Math.min(...daySet), maxDay = Math.max(...daySet);
[["min-day", minDay], ["max-day", maxDay]].forEach(([id, day]) => {
    const dateEl = document.getElementById(id);
    [["min", minDay], ["max", maxDay], ["value", day]].forEach(([attr, val]) => {
        dateEl[attr] = offsetToDate(val)
    });
});

function offsetToDate(offset, hyphens = true) {
    return new Date(dayOffset + offset * 86400000).toISOString().slice(0, 10).replaceAll("-", hyphens ? "-" : "");
}

function formatDir(dir, withService = false) {
    return directions[dir % directions.length] + (withService ? ` (${services[Math.floor(dir / directions.length)]})` : "");
}

function pluralize(count, singular, plural = null) {
    return `${count} ${count === 1 ? singular : (plural || singular + "s")}`;
}

function pushSearchState(url) {
    if (!window.location.search && url.search) { // Replace the empty history state
        history.replaceState({ query: url.search }, "", url);
    } else {
        history.pushState({ query: url.search }, "", url);
    }
}

let firstStopId, secondStopId;
let secondStops, paths, selectedData;
let grid, chartFn, chartStyle;

function resetFilters() {
    document.getElementById("min-trip-count").value = 2; // 1 contains too many outliers
    document.getElementById("min-hour").value = 3;
    document.getElementById("max-hour").value = 26;
    document.getElementById("min-day").value = document.getElementById("min-day").min;
    document.getElementById("max-day").value = document.getElementById("max-day").max;
    if (secondStopId) {
        selectSecondStop(secondStopId);
    }
};
document.getElementById("reset-filters").addEventListener("click", resetFilters);
resetFilters();

let viewport;
const d3zoom = d3.zoom()
    .filter(() => {
        const ev = d3.event;
        if (ev.target.closest("text") && ["mousedown", "dblclick"].includes(ev.type)) {
            return false; // Disable zooming when double-clicking on text elements
        }
        return true;
    })
    .on("zoom", () => {
        if (viewport) {
            viewport.attr("transform", d3.event.transform);
        }
    });
const svgMargin = 10;

function resetSVG() {
    const svg = d3.select("#dag");
    svg.selectAll("*").remove();
    svg.attr("viewBox", null).call(d3zoom.transform, d3.zoomIdentity);
    viewport = null;
    return svg;
}

function resetMap(resetURL = true) {
    if (resetURL) {
        const url = new URL(window.location.href);
        url.searchParams.delete("firstStop");
        url.searchParams.delete("secondStop");
        pushSearchState(url);
    }

    firstStopMarker?.remove();
    secondStopMarker?.remove();
    firstStopMarker = secondStopMarker = null;

    firstStopId = secondStopId = null;
    secondStops = {}, paths = {}, selectedData = {};
    chartStyle = 0;

    selectedStops.clearLayers();
    allStops.addTo(map);

    document.getElementById("reset").style.visibility = "hidden";
    document.getElementById("data-operations").style.visibility = "hidden";
    document.getElementById("processing").classList.add("hidden");

    resetSVG();
    resetTable();
    resetChart();
}
document.getElementById("reset").addEventListener("click", () => resetMap());

function selectFirstStop(stopId) {
    map.removeLayer(allStops);
    firstStopMarker = stopMarker(stopId).addTo(map);
    firstStopMarker._icon.style.filter = "hue-rotate(270deg)"; // Change color to green
    firstStopId = stopId;

    const stack = dirsPerStop[stopId].map(dirId => [stopId, dirId]);
    const visited = new Set(
        stack.map(([currStop, dir]) => `${currStop},${dir}`)
    );
    while (stack.length > 0) { // DFS to find all {secondStopId: [dir1, dir2, ...]} reachable from firstStopId
        const [currStop, dir] = stack.pop();
        if (!stop_segs[currStop]) {
            continue;
        }
        for (const [nextStop, dirs] of Object.entries(stop_segs[currStop])) {
            if (!dirs.hasOwnProperty(dir)) {
                continue;
            }
            secondStops[nextStop] = (secondStops[nextStop] || new Set()).add(dir);

            const nextKey = `${nextStop},${dir}`;
            if (!visited.has(nextKey)) {
                visited.add(nextKey);
                stack.push([nextStop, dir]);
            }
        }
    }

    Object.keys(secondStops).forEach(stopId => {
        stopMarker(stopId, "selectSecondStop", [...secondStops[stopId]]).addTo(selectedStops);
    });

    document.getElementById("reset").style.visibility = "visible";
}

function filterSegs(segs, verify = false) { // Filter takes stop_segs[from][to][dir] and returns [[tripId, day, hour, time], ...]
    // TODO: Implement filtering logic based on user input (e.g., time of day, day of week, etc.)

    const minTripCount = parseInt(document.getElementById("min-trip-count").value) || 0;
    const minHour = parseInt(document.getElementById("min-hour").value) || 3;
    const maxHour = parseInt(document.getElementById("max-hour").value) || 26;

    // Days since 2017-01-01
    const minDayStr = document.getElementById("min-day").value;
    const maxDayStr = document.getElementById("max-day").value;
    const minDayFilter = minDayStr ? (Date.UTC(+minDayStr.slice(0, 4), +minDayStr.slice(5, 7) - 1, +minDayStr.slice(8, 10)) - dayOffset) / 86400000 : minDay;
    const maxDayFilter = maxDayStr ? (Date.UTC(+maxDayStr.slice(0, 4), +maxDayStr.slice(5, 7) - 1, +maxDayStr.slice(8, 10)) - dayOffset) / 86400000 : maxDay;

    const filteredSegs = [];
    for (const [day, hours] of Object.entries(segs)) {
        for (const [index, timeTrips] of hours.split("|").entries()) {
            const hour = index + 3; // service day: 03:00 to 26:00
            if (
                timeTrips.length === 0 ||
                hour < minHour || hour > maxHour ||
                day < minDayFilter || day > maxDayFilter
            ) {
                continue;
            }
            for (const timeTrip of timeTrips.split(",")) {
                const [time, tripInfoIndex] = timeTrip.split("_");

                // TODO: filter by time or tripInfoIndex if needed
                filteredSegs.push([parseInt(tripInfoIndex), parseInt(day), hour, parseInt(time)]);

                if (verify && filteredSegs.length >= minTripCount) {
                    return true;
                }
            };
        }
    }
    return verify ? false : filteredSegs; // Verify failed if early return did not happen
}

function selectSecondStop(stopId, userInitiated = true) { // filter takes stop_segs[from][to][dir] and returns true if the segment should be included
    document.getElementById("processing").classList.remove("hidden");

    secondStopId = stopId.toString();
    selectedStops.clearLayers();
    secondStopMarker?.remove();
    secondStopMarker = stopMarker(secondStopId).addTo(map);
    secondStopMarker._icon.style.filter = "hue-rotate(140deg)"; // Change color to red

    const url = new URL(window.location.href);
    url.searchParams.set("firstStop", firstStopId);
    url.searchParams.set("secondStop", secondStopId);
    if (userInitiated) {
        pushSearchState(url);
    } else { // State transition, fit map to bounds so stops are visible
        map.fitBounds([
            [stops[firstStopId][1], stops[firstStopId][2]],
            [stops[secondStopId][1], stops[secondStopId][2]]
        ], { // Default marker: 25px tall, 41px wide, anchor: [12, 41], add 10px margin
            paddingTopLeft: [22, 51],
            paddingBottomRight: [23, 10],
            animate: false
        });
    }

    requestAnimationFrame(() => requestAnimationFrame(() => {

    paths = {};
    for (const dir of secondStops[secondStopId]) { // DFS to find all {dir: [[stop1, stop2], ...]} segments from firstStopId to secondStopId
        const canReachSecondStop = new Set([secondStopId]);
        const stack = [secondStopId];
        const reverseAdjacency = {};

        for (const [from, tos] of Object.entries(stop_segs)) {
            for (const [to, dirs] of Object.entries(tos)) {
                if (dirs.hasOwnProperty(dir) && filterSegs(dirs[dir], true)) {
                    reverseAdjacency[to] = (reverseAdjacency[to] || new Set()).add(from);
                }
            }
        }

        while (stack.length > 0) {
            const currStop = stack.pop();

            for (const prevStop of reverseAdjacency[currStop] || []) {
                if (!canReachSecondStop.has(prevStop)) {
                    canReachSecondStop.add(prevStop);
                    stack.push(prevStop);
                }
            }
        }

        const segments = [];
        for (const from of [firstStopId, ...Object.keys(secondStops)]) { // secondStops doesn't include firstStopId so add it manually
            if (from !== firstStopId && !secondStops[from].has(dir)) {
                continue;
            }
            for (const [to, dirs] of Object.entries(stop_segs[from] || {})) {
                if (dirs.hasOwnProperty(dir) && canReachSecondStop.has(to) && filterSegs(dirs[dir], true)) {
                    segments.push([from, to]);
                }
            }
        }
        if (segments.length > 0) {
            paths[dir] = segments;
        }
    }

    const middleStops = {};
    for (const [dir, segs] of Object.entries(paths)) {
        segs.flat().forEach(stopId => {
            if (stopId === firstStopId || stopId === secondStopId) {
                return;
            }
            middleStops[stopId] = (middleStops[stopId] || new Set()).add(dir);
        });
    }
    Object.keys(middleStops).forEach(stopId => {
        stopMarker(stopId, null, [...middleStops[stopId]]).addTo(selectedStops);
    });

    renderDAG();

    document.getElementById("processing").classList.add("hidden");
    document.getElementById("data-operations").style.visibility = "visible";
    }));
}

// Re-filter segments and re-render DAG
const filterTimeouts = {};
["min-trip-count", "min-hour", "max-hour", "min-day", "max-day"].forEach(id => {
    document.getElementById(id).addEventListener("input", () => {
        if (secondStopId) {
            clearTimeout(filterTimeouts[id]);
            filterTimeouts[id] = setTimeout(() => selectSecondStop(secondStopId), 500);
        }
    });
});

function renderDAG() { // Side effect: sets selectedData
    selectedData = {
        allSortedStops: [],
        completeTrips: [],
        filteredSegs: {},
        longestPaths: {},
    };
    const svg = resetSVG();

    const enlargedPane = document.querySelector("#panes > .enlarged");
    enlargedPane?.classList.remove("enlarged");

    svg.append("style").text(`
        #dag {
            display: block;
            width: 100%;
            height: 100%;
        }

        #dag line {
            stroke: black;
            stroke-width: 1px;
        }

        #dag .node rect {
            stroke: red;
            fill: white;
            stroke-width: 1px;
        }

        #dag .label, #dag .edgeLabel {
            fill: black;
            font: 12px Arial, "Liberation Sans", sans-serif;
            stroke: white;
            stroke-width: 4px;
            stroke-linejoin: round;
            paint-order: stroke fill;
        }

        #dag .edgeLabel {
            cursor: help;
        }

        #dag .direction-label {
            fill: black;
            font: bold 16px Arial, "Liberation Sans", sans-serif;
        }

        #dag .edgePath path {
            stroke-width: 2px;
            fill: none;
        }

        #dag .edgePath marker path {
            fill: black;
        }
    `);

    viewport = svg.append("g");

    let xOffset = 20;

    function setNode(graph, stopId) {
        if (!graph.hasNode(stopId)) {
            graph.setNode(stopId, {
                label: `${stopId} ${stops[stopId][0]}`,
                rx: 5,
                ry: 5,
                padding: 5
            });
        }
    }

    const segKey = (from, to, dir) => `${from}-${to}-${dir}`;

    for (const [dir, segs] of Object.entries(paths).sort( // Sort by route first, then service
        ([a], [b]) => formatDir(a).localeCompare(formatDir(b), "en-US") || a - b
    )) {
        const graph = new dagreD3.graphlib.Graph()
            .setGraph({
                rankdir: "TB",
                nodesep: 20,
                ranksep: 40,
                marginx: 0,
                marginy: 0
            })
            .setDefaultEdgeLabel(() => ({}));

        const medianTimes = {};
        segs.forEach(([from, to]) => {
            const key = segKey(from, to, dir);
            const filteredSegs = filterSegs(stop_segs[from][to][dir]);
            selectedData.filteredSegs[key] = filteredSegs;
            medianTimes[key] = d3.median(filteredSegs, seg => seg[3]); // seg[3] is the time
        });

        const domain = d3.extent(Object.values(medianTimes).filter(v => v >= 0)).reverse(); // Ignore negative (erroneous) times for color scaling
        const edgeColorScale = d3.scaleSequential(d3.interpolateViridis).domain(domain);
        
        for (const [from, to] of segs) {
            const key = segKey(from, to, dir);
            const filteredSegs = selectedData.filteredSegs[key];

            setNode(graph, from);
            setNode(graph, to);

            const unique = [new Set(), new Set(), new Set()];
            for (const seg of filteredSegs) {
                unique[0].add(seg[0]);
                unique[1].add(seg[1]);
                unique[2].add(seg[2]);
            }
            const edgeStats = [
                filteredSegs.length,
                unique[0].size,
                unique[1].size,
                unique[2].size,
                medianTimes[key] + "s"
            ];

            graph.setEdge(from, to, {
                curve: d3.curveBasis,
                arrowhead: "vee",
                label: edgeStats.join(" "),
                tooltip: (
                    `${from}-${to}\n` +
                    ["data row", "unique trip", "unique day", "covered hour"].map((label, i) => pluralize(edgeStats[i], label)).join("\n") +
                    `\n${edgeStats[4]} median time`
                ),
                style: `stroke: ${edgeColorScale(medianTimes[key])};`
            });
        }

        const group = viewport.append("g").attr("class", "direction").attr("transform", `translate(${xOffset}, 0)`);
        const inner = group.append("g").attr("transform", "translate(0, 10)");

        const sortedStops = dagreD3.graphlib.alg.topsort(graph);
        selectedData.allSortedStops.push(...sortedStops);

        const dist = {}, prev = {};
        sortedStops.forEach(stopId => {
            dist[stopId] = 0;
            prev[stopId] = null;
        });
        sortedStops.forEach(stopId => {
            graph.outEdges(stopId).forEach(edge => {
                const to = edge.w;
                if (dist[stopId] + 1 > dist[to]) {
                    dist[to] = dist[stopId] + 1;
                    prev[to] = stopId;
                }
            });
        });
        let endStop = sortedStops[sortedStops.length - 1];
        const longestPath = [];
        while (endStop !== null) {
            longestPath.push(endStop);
            endStop = prev[endStop];
        }

        selectedData.longestPaths[dir] = longestPath.reverse();
        longestPath.forEach((stopId) => graph.node(stopId).style = "stroke: black;"); // Only highlight nodes not on the longest path
        new dagreD3.render()(inner, graph);

        let bbox = group.node().getBBox();
        const labelText = formatDir(dir, true);
        const label = group.append("text")
            .attr("class", "direction-label")
            .attr("data-label", labelText)
            .attr("x", bbox.x + bbox.width / 2)
            .attr("text-anchor", "middle")
            .text(labelText);

        const labelBBox = label.node().getBBox(), gap = 10;
        if (bbox.width > labelBBox.width + 4 * gap) {
            group.append("line")
                .attr("x1", bbox.x)
                .attr("y1", -5)
                .attr("x2", labelBBox.x - gap)
                .attr("y2", -5);
            group.append("line")
                .attr("x1", labelBBox.x + labelBBox.width + gap)
                .attr("y1", -5)
                .attr("x2", bbox.x + bbox.width)
                .attr("y2", -5);
        }

        bbox = group.node().getBBox(); // Update bbox after adding the label
        group.attr("transform", `translate(${xOffset - bbox.x}, 0)`);
        xOffset += + bbox.width + 20;

        inner.selectAll("g.edgeLabel text").append("title").text(v => graph.edge(v).tooltip);
    }

    const bbox = viewport.node().getBBox();
    svg.attr("viewBox", `${bbox.x - svgMargin} ${bbox.y - svgMargin} ${bbox.width + 2 * svgMargin} ${bbox.height + 2 * svgMargin}`);
    svg.call(d3zoom);

    enlargedPane?.classList.add("enlarged");
    if (selectedData.allSortedStops.length > 0) { // Do not populate/render empty table/chart
        populateTable();
        renderChart();
    } else {
        resetTable();
        resetChart();
    }
}

function resetTable() {
    grid?.dispose();
    grid = null;
    document.getElementById("table").innerHTML = "";
}

function populateTable() {
    const segsByTrip = {};
    for (const [key, segs] of Object.entries(selectedData.filteredSegs)) {
        const [from, to, dir] = key.split("-");
        for (const seg of segs) {
            const [tripInfoIndex, day, hour, time] = seg;
            const [trip, run] = trip_info[tripInfoIndex].split("_");
            const tripDayKey = `${trip}-${day}`;
            let tripDayRow = segsByTrip[tripDayKey];
            if (!tripDayRow) {
                tripDayRow = segsByTrip[tripDayKey] = {
                    trip,
                    run,
                    direction: formatDir(dir, true),
                    day: offsetToDate(day, false),
                    rawDay: day,
                    "start\nhour": hour,
                    "end\nhour": hour,
                };
            } else {
                tripDayRow["start\nhour"] = Math.min(tripDayRow["start\nhour"], hour);
                tripDayRow["end\nhour"] = Math.max(tripDayRow["end\nhour"], hour);
            }
            tripDayRow[`${from}\n${to}`] = time;
        }
    }

    for (const tripDayRow of Object.values(segsByTrip)) {
        const nextStop = {};
        for (const key in tripDayRow) {
            const sep = key.indexOf("\n");
            if (sep !== -1) {
                nextStop[key.slice(0, sep)] = [key.slice(sep + 1), tripDayRow[key]];
            }
        }
        let currStop = firstStopId, totalTime = 0;
        while (currStop !== secondStopId) {
            const next = nextStop[currStop];
            if (!next) {
                break;
            }
            totalTime += next[1];
            currStop = next[0];
        }

        if (currStop === secondStopId) {
            tripDayRow["total\ntime"] = totalTime;
            selectedData.completeTrips.push(tripDayRow);
        }
    }

    const tripInfoKeys = ["trip", "day", "run", "direction", "start\nhour", "end\nhour"];
    const nonSegKeys = [...tripInfoKeys, "total\ntime"];
    const stopOrder = Object.fromEntries(selectedData.allSortedStops.map((stopId, index) => [stopId, index]).reverse());
    const stopSegTooltips = { "total\ntime": `${firstStopId} ${stops[firstStopId][0]}\n${secondStopId} ${stops[secondStopId][0]}` };
    const tableFont = '16px Arial, "Liberation Sans", sans-serif';
    let uniqueCounts = {};

    const schema = nonSegKeys.concat(
        [...new Set(Object.keys(selectedData.filteredSegs).map(key => {
            const [from, to, dir] = key.split("-");
            stopSegTooltips[`${from}\n${to}`] = `${from} ${stops[from][0]}\n${to} ${stops[to][0]}`;
            return `${from}\n${to}`;
        }))].sort((a, b) => {
            const [aFrom, aTo] = a.split("\n"), [bFrom, bTo] = b.split("\n");
            return stopOrder[aFrom] - stopOrder[bFrom] || stopOrder[aTo] - stopOrder[bTo];
        })
    ).map((key) => {
        const isString = ["day", "run", "direction"].includes(key);
        const schemaEntry = {
            name: key,
            type: isString ? "string" : "number"
        };
        if (!isString) {
            schemaEntry.sorter = (colName, dir) => {
                const baseSorter = grid.sorters.number(colName, dir);
                return (a, b) => {
                    const aNull = a[colName] == null, bNull = b[colName] == null;
                    if (aNull && bNull) {
                        return 0;
                    } else if (aNull) {
                        return 1;
                    } else if (bNull) {
                        return -1;
                    } else {
                        return baseSorter(a, b);
                    }
                }
            }
        }
        return schemaEntry;
    });

    if (Object.keys(schema).length - nonSegKeys.length === 1) { // Only one segment column, starthour === endhour
        schema.forEach(col => {
            if (col.name === "start\nhour") {
                col.title = "hour";
            } else if (["end\nhour", "total\ntime"].includes(col.name)) {
                col.hidden = true;
            }
        });
    }

    resetTable();
    grid = canvasDatagrid({
        allowColumnReordering: false,
        columnHeaderClickBehavior: "select",
        data: Object.values(segsByTrip),
        editable: false,
        ellipsisText: "",
        fillLastColumn: false,
        parentNode: document.getElementById("table"),
        saveAppearance: false,
        selectionFollowsActiveCell: true,
        showClearSettingsOption: false,
        showFilter: true,
        style: {
            columnHeaderCellHeight: 66
        }
    });
    grid.style.width = grid.style.height = "100%";
    grid.frozenColumn = 3;

    grid.addEventListener("rendertext", function (e) {
        const cell = e.cell;
        if (cell.isColumnHeader || cell.isCorner) {
            let text;
            if (cell.isColumnHeader) {
                text = e.cell.header.title || e.cell.header.name;
                text = `${text}${text.includes("\n") ? "" : "\n"}\n${uniqueCounts[cell.header.name]}`;
            } else {
                text = "Key\n\nUniq";
                cell.fontHeight = 16;
                cell.calculatedLineHeight = 19;
                cell.paddingLeft = 5;
                e.ctx.font = tableFont;
                e.ctx.fillStyle = "black";
            }
            cell.text.lines = text.split("\n").map(line => ({
                value: line,
                width: grid.ctx.measureText(line).width
            }));
            cell.verticalAlignment = "top";

        } else if (cell.value != null) {
            const value = String(cell.value).trim();
            cell.text.lines = [{ // Hack to prevent trailing whitespace from being added to numbers
                value,
                width: grid.ctx.measureText(value).width
            }];
        }
    });

    Object.keys(grid.filters).forEach(type => {
        const origFilter = grid.filters[type];
        grid.filters[type] = (val, filterFor) => {
            if (filterFor === "non-blanks") {
                return val !== undefined;
            }
            return origFilter(val, filterFor);
        };
    });

    grid.schema = schema; // Setting schema binds the filter functions

    // Better fitColumnToValues() with multi-line column header support
    grid.ctx.font = grid.style.headerFont = grid.style.cellFont = tableFont;
    const headerPadding = (
        grid.style.columnHeaderOrderByArrowMarginLeft +
        grid.style.columnHeaderOrderByArrowWidth +
        grid.style.columnHeaderOrderByArrowMarginRight
    );
    const columnWidths = Object.fromEntries(schema.map(col => [
        col.name, Math.max(...col.name.split("\n").map(seg => grid.ctx.measureText(seg).width)) + headerPadding
    ]));
    for (const row of grid.data) {
        for (const [colName, col] of Object.entries(row)) {
            columnWidths[colName] = Math.max(
                columnWidths[colName],
                grid.ctx.measureText(col == null ? "" : col).width
            );
        }
    }
    const cellPadding = grid.style.cellPaddingLeft + grid.style.cellPaddingRight;
    grid.schema.forEach((col, index) => {
        grid.setColumnWidth(index, columnWidths[col.name] + cellPadding);
    });

    grid.addEventListener("mousemove", e => {
        if (e?.cell?.isColumnHeader && grid.dragMode === "cell") {
            const uniqueCount = uniqueCounts[e.cell.header.name];
            grid.title = `${stopSegTooltips[e.cell.header.name] || ""}\n${pluralize(uniqueCount, "unique value")}`;
            grid.style.cursor = "help";
        } else {
            grid.removeAttribute("title");
            grid.style.cursor = grid.dragMode === "cell" ? "default" : grid.dragMode;
        }
    });

    grid.addEventListener("contextmenu", e => {
        const isFrozen = grid.frozenColumn === 3;
        const selRows = Math.min(grid.visibleSchema.length, Math.max(0, grid.selectionBounds.right + 1 - grid.selectionBounds.left));
        const selCols = Math.min(grid.viewData.length, Math.max(0, grid.selectionBounds.bottom + 1 - grid.selectionBounds.top));

        for (let i = e.items.length - 1; i >= 0; i--) {
            let title = e.items[i]?.title;
            title = typeof title === "string" ? title : title.textContent || "";
            if (title.startsWith("Add/Remove ") || title.startsWith("Hide ")) {
                e.items.splice(i, 1);
            }
        }

        e.items.push(
            {
                title: `${isFrozen ? "Unfreeze" : "Freeze"} trip, day, and run`,
                click: () => {
                    grid.frozenColumn = isFrozen ? 0 : 3;
                    grid.resize();
                    grid.draw();
                }
            }
        );

        const col = e.cell?.header?.name;
        if (e.cell?.isCorner || !col) {
            return;
        }

        if (!tripInfoKeys.includes(col)) {
            e.items.splice(1, 0, {
                title: `Filter non-blanks in ${col}`,
                click: () => setTimeout(() => grid.setFilter(col, "non-blanks"), 0)
            });
        }
        if (!nonSegKeys.includes(col)) {
            e.items.push({
                title: `View data for only ${col}`,
                click: () => {
                    const [from, to] = col.split("\n");
                    resetMap(false);
                    selectFirstStop(from);
                    selectSecondStop(to);
                }
            });
        }
        e.items.push({ title: `${pluralize(selRows, "row")} x ${pluralize(selCols, "column")} selected` });
    });

    let prevViewData = null;
    grid.addEventListener("resize", () => {
        if (grid.viewData === prevViewData) {
            return;
        }
        prevViewData = grid.viewData;
        const visibleRows = grid.viewData || [];
        if (visibleRows.length === 0) {
            return;
        }

        uniqueCounts = {};
        for (let col = 0; col < grid.schema.length; col++) {
            const key = grid.schema[col].name;
            const values = new Set([undefined]);
            for (let row = 0; row < visibleRows.length; row++) {
                values.add(visibleRows[row][key]);
            }
            uniqueCounts[key] = values.size - 1; // Exclude undefined
        }

        let changed = false;
        grid.schema.forEach(col => {
            if (nonSegKeys.includes(col.name)) {
                return;
            }
            const shouldHide = visibleRows.every(row => row[col.name] === undefined);
            if (col.hidden !== shouldHide) {
                col.hidden = shouldHide;
                changed = true;
            }
        })
        if (changed) {
            grid.resize();
        }
    });
}

const chartStyles = [
    totalTimeScatter.bind( // 2017-01-01 was a Sunday
        null, "rawDay", "Day",
        (x) => `${services[[2, 0, 0, 0, 0, 0, 1][x % 7]]} ${offsetToDate(x, false).slice(4)}`,
        (x) => new Date(dayOffset + x * 86400000).toLocaleDateString("en-US", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "UTC"
        })
    ),
    totalTimeScatter.bind(null, "start\nhour", "Hour")
];

function resetChart() {
    d3.select("#chart").selectAll("*").remove();
    chartFn = null;
    document.getElementById("direction-label-colors").innerHTML = "";
}

function renderChart() {
    resetChart();
    const renderFn = chartStyles[chartStyle]();
    chartFn = () => chart.clientWidth > 0 && renderFn();
    chartFn();
}

function cycleChart() {
    chartStyle = (chartStyle + 1) % chartStyles.length;
    renderChart();
}
document.getElementById("cycle-chart").addEventListener("click", cycleChart);

function restoreZoom(zoom, yScale, origYScale) {
    const [y0, y1] = yScale.domain();
    const [d0, d1] = origYScale.domain(), [r0, r1] = origYScale.range();
    const k = (d1 - d0) / (y1 - y0);
    const ty = r0 - k * origYScale(y0);
    d3.select(".plot-area").call(zoom.transform, d3.zoomIdentity.translate(0, ty).scale(k));
}

function totalTimeScatter(xKey, xLabel, xTickFormat = (x) => x, xTooltip = null) {
    const data = selectedData.completeTrips;
    const yKey = "total\ntime";
    const getGroup = (d) => d.direction.slice(0, d.direction.indexOf(" "));

    const xExtent = d3.extent(data, d => d[xKey]);
    const xScale = d3.scaleLinear()
        .domain([xExtent[0] - 1, xExtent[1] + 1])
    const yScale = d3.scaleLinear()
        .domain(d3.extent(data, d => d[yKey]))
        .nice();

    const origXScale = xScale.copy(), origYScale = yScale.copy();
    const maxXTicks = xScale.domain()[1] - xScale.domain()[0] + 1;

    const dirGroups = [...new Set(data.map(getGroup))].sort(d3.ascending);
    const colors = d3.range(dirGroups.length).map(i => d3.hcl(i * 360 / dirGroups.length, 74, 39));
    const colorScale = d3.scaleOrdinal()
        .domain(dirGroups)
        .range(colors.map(c => c.copy({ opacity: 0.25 }).toString()));
    const opaqueColorScale = d3.scaleOrdinal()
        .domain(dirGroups)
        .range(colors.map(c => c.toString()));

    const medians = d3.nest()
        .key(getGroup)
        .key(d => d[xKey])
        .rollup(values => d3.median(values, d => d[yKey]))
        .entries(data);
    medians.forEach(group => group.values.sort((a, b) => d3.ascending(+a.key, +b.key)));

    const zoom = d3.zoom().scaleExtent([1, Infinity]).on("zoom", () => {
        yScale.domain(d3.event.transform.rescaleY(origYScale).domain());
        chartFn();
    });

    let prevHeight, initialZoomApplied = false;

    const points = fc
        .seriesCanvasPoint()
        .crossValue(d => d[xKey])
        .mainValue(d => d[yKey])
        .size(50)
        .decorate((ctx, d) => {
            ctx.fillStyle = ctx.strokeStyle = colorScale(getGroup(d));
        });

    const lines = fc
        .seriesCanvasMulti()
        .series(medians.map(group => fc
            .seriesCanvasLine()
            .crossValue(d => +d.key)
            .mainValue(d => d.value)
            .decorate(ctx => {
                ctx.strokeStyle = opaqueColorScale(group.key);
                ctx.lineWidth = 2;
            })
        ))
        .mapping((data, index) => medians[index].values);

    const chart = fc
        .chartCartesian(xScale, yScale)
        .canvasPlotArea(fc
            .seriesCanvasMulti()
            .series([points, lines])
        )
        .xLabel(`Time ${xLabel}`)
        .xTickFormat(xTickFormat)
        .xDecorate(sel => {
            if (xTooltip) {
                sel.selectAll(".tick text").append("title").text(xTooltip);
            }
        })
        .yTickFormat(d3.format("")) // Remove trailing zeros
        .yDecorate(sel => sel.selectAll(".tick text").append("title").text(sec => (
            Math.abs(sec) < 3600 ? `${(sec / 60).toFixed(1)} mins` : `${(sec / 3600).toFixed(2)} hours`
        )))
        .decorate(sel => {
            sel.select(".plot-area")
                .on("measure.range", () => {
                    const { width, height } = d3.event.detail;
                    const [minY, maxY] = yScale.domain();

                    origXScale.range([0, width]);
                    if (height !== prevHeight) {
                        prevHeight = height;
                        origYScale.range([height, 0]);
                        if (initialZoomApplied) { // Prevent duplicate call
                            restoreZoom(zoom, yScale, origYScale);
                        }
                    }

                    if (!initialZoomApplied) {
                        yScale.domain([0, d3.quantile(data.map(d => d[yKey]).sort(d3.ascending), 0.99)]);
                        restoreZoom(zoom, yScale, origYScale);
                        initialZoomApplied = true;
                    }

                    chart.xTicks(Math.min(Math.floor(width / 12.5), maxXTicks));
                    chart.yTickValues(yScale.ticks( // Recalculate yTicks due to zooming
                        Math.floor(height / 25),
                        Math.floor(maxY) - Math.floor(minY) + 1
                    ).filter(Number.isInteger));
                })
                .call(zoom)
                .on("dblclick.zoom", null);
        });

    const dirLabelColors = {};
    document.querySelectorAll("[data-label]").forEach(el => {
        const group = getGroup({ direction: el.getAttribute("data-label") });
        dirLabelColors[group] = `#dag .direction-label[data-label^="${group} "] { fill: ${opaqueColorScale(group)}; }`;
    });
    document.getElementById("direction-label-colors").innerHTML = Object.values(dirLabelColors).join("\n");

    return () => d3.select("#chart").datum(data).call(chart);
}

function hourTimeBar() {

}

function exportSVG() {
    const svgEl = document.getElementById("dag").cloneNode(true);
    svgEl.getElementsByTagName("g")[0].removeAttribute("transform");
    svgEl.removeAttribute("style");

    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const viewBox = svgEl.getAttribute("viewBox").split(" ");
    bgRect.setAttribute("x", viewBox[0]);
    bgRect.setAttribute("y", viewBox[1]);
    bgRect.setAttribute("width", viewBox[2]);
    bgRect.setAttribute("height", viewBox[3]);
    bgRect.setAttribute("fill", "#fff");
    svgEl.insertBefore(bgRect, svgEl.firstChild);

    svgEl.querySelectorAll("[marker-start], [marker-mid], [marker-end]").forEach(el => {
        for (const attr of ["marker-start", "marker-mid", "marker-end"]) {
            const value = el.getAttribute(attr);
            if (value) {
                el.setAttribute(attr, value.replace(/url\([^#]*#/, "url(#")); // Remove URL prefix for SVG export
            }
        }
    });

    document.body.appendChild(svgEl);
    const bbox = svgEl.getBBox();
    document.body.removeChild(svgEl);

    svgEl.setAttribute("viewBox", `${bbox.x - svgMargin} ${bbox.y - svgMargin} ${bbox.width + 2 * svgMargin} ${bbox.height + 2 * svgMargin}`);
    svgEl.setAttribute("width", bbox.width + 2 * svgMargin);
    svgEl.setAttribute("height", bbox.height + 2 * svgMargin);

    let source = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([source], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `wt_perf_analysis_${firstStopId}_${secondStopId}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
document.getElementById("export-svg").addEventListener("click", exportSVG);

function processQueryParams(query) {
    resetMap(false);
    const urlParams = new URLSearchParams(query);
    const firstStop = urlParams.get("firstStop"), secondStop = urlParams.get("secondStop");
    if (fromStops.hasOwnProperty(firstStop)) {
        selectFirstStop(firstStop);
        if (secondStops.hasOwnProperty(secondStop)) {
            selectSecondStop(secondStop, false);
        }
    }
}
processQueryParams(window.location.search);

window.history.replaceState({ query: window.location.search }, "", null);
window.addEventListener("popstate", e => e.state?.query != null && processQueryParams(e.state.query));