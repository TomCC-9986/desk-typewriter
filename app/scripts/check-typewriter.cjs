// Run from app/ with node_modules/.bin/electron scripts/check-typewriter.cjs [output-directory] [model.glb] [packaged.app]
// Exercises the real Three.js renderer without loading the main process, desktop profile, network or messaging code.
const { app, BrowserWindow, session, ipcMain } = require("electron");
const { build } = require("esbuild");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const out = path.resolve(process.argv[2] || "build/typewriter-check");
const model = path.resolve(process.argv[3] || path.join(root, "src/windows/typewriter/model/typewriter.glb"));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "typewriter-qa-"));
app.setPath("userData", temp);
app.commandLine.appendSwitch("disable-background-networking");
app.dock?.hide();
app.on("window-all-closed", () => {});

async function testRenderer(noBatch) {
  if (noBatch) {
    const original = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      return name === "WEBGL_multi_draw" ? null : original.call(this, name);
    };
  }
  const { Typewriter3D } = window.machineModule;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const m = new Typewriter3D(860, 980, 300);
  document.body.appendChild(m.canvas);
  await m.ready;
  await m.paperImg.decode();
  const images = {};
  const capture = (name, camera = m.camera) => {
    m.renderer.render(m.scene, camera);
    images[name] = m.canvas.toDataURL().split(",")[1];
  };
  m.drawSign("林夏", "");
  const home = m.carriage.position.x;
  m.setPosition(0, 12);
  m.setYaw(-0.36);
  m.setPitch(0.105);
  capture("01-desktop");
  const { calls, triangles } = m.renderer.info.render;
  const materialNames = new Set(), maps = new Set();
  const visibility = { primitives: 0, vertices: 0, min: 1, max: 0 };
  const nickel = new Set();
  let minNormal = Infinity, maxNormal = 0;
  m.rig.traverse(o => {
    if (!o.isMesh || o === m.paper || m.signMeshes.includes(o)) return;
    const { geometry, material } = o;
    const color = geometry.getAttribute("color");
    if (material.name === "A2.nickel") nickel.add(material.roughness);
    if (color && material.name.startsWith("A2.")) {
      assert(color.normalized && color.itemSize === 3 && color.count === geometry.attributes.position.count, "Invalid visibility stream");
      visibility.primitives++;
      visibility.vertices += color.count;
      for (let i = 0; i < color.count; i++) {
        const v = color.getX(i);
        assert(v === color.getY(i) && v === color.getZ(i), "Unexpected colored AO");
        visibility.min = Math.min(v, visibility.min);
        visibility.max = Math.max(v, visibility.max);
      }
    }
    const normal = geometry.getAttribute("normal");
    assert(normal, "Missing normals: " + o.name);
    for (let i = 0; i < normal.count; ++i) {
      const len = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
      minNormal = Math.min(minNormal, len);
      maxNormal = Math.max(maxNormal, len);
    }
    for (const mat of [].concat(material)) {
      materialNames.add(mat.name);
      for (const map of Object.values(mat).filter(v => v?.isTexture)) {
        assert(map.image?.width > 0, "Texture failed to load: " + mat.name);
        assert(geometry.hasAttribute("uv"), "Missing texture coordinates: " + o.name);
        maps.add(map.name || mat.name);
      }
    }
  });
  const atelier = !!m.rig.getObjectByName("atelier_v2");
  if (visibility.primitives && atelier) {
    assert(visibility.min > 0 && visibility.min < 0.85 && visibility.max === 1, "Invalid baked occlusion");
    assert(nickel.size === 2, "Key stems and polished nickel must not share the same finish");
  }
  assert(m.keys.size === 44 && m.keys.has(".") && m.bars.length === (atelier ? 42 : 36) && maps.size, "Incomplete rig or textures");

  // Check all four borders for cut-off alpha, including the envelope and the desktop shadows.
  const border = { views: 0, maxAlpha: 0 };
  if (atelier) {
    const gl = m.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const pixels = new Uint8Array(Math.max(w, h) * 4);
    const sample = (x, y, width, height) => {
      gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      for (let i = 3; i < width * height * 4; i += 4) border.maxAlpha = Math.max(border.maxAlpha, pixels[i]);
    };
    for (const yaw of [-Math.PI / 4, -0.67, -0.36, 0, 0.38, 0.57, Math.PI / 4]) {
      m.setYaw(yaw);
      for (const pitch of [-0.22, 0, 0.27, 0.5]) {
        m.setPitch(pitch);
        m.renderer.render(m.scene, m.camera);
        sample(0, 0, 1, h); sample(w - 1, 0, 1, h);
        sample(0, 0, w, 1); sample(0, h - 1, w, 1);
        assert(border.maxAlpha === 0, "Clipped frame at yaw=" + yaw + " pitch=" + pitch);
        border.views++;
      }
    }
    m.setYaw(-0.36);
    m.setPitch(0.105);
  }

  // Drive the real frame loop with a deterministic clock so the 44 ms impact can be inspected on any GPU.
  let tick, clock = 0;
  window.requestAnimationFrame = cb => { tick = cb; return 1; };
  performance.now = () => clock;
  const advance = ms => { clock += ms; tick(clock); };
  const key = m.keys.get("A"), ribbon = m.ribbon;
  const keyY = key.position.y, ribbonY = ribbon.position.y;
  const checkRest = () => {
    assert(Math.abs(key.position.y - keyY) < 1e-6, "Key did not rebound");
    assert(Math.abs(ribbon.position.y - ribbonY) < 1e-6, "Ribbon did not return");
    assert(m.bars.every(b => 1 - Math.abs(b.mesh.quaternion.dot(b.rest)) < 1e-6), "Typebar stuck");
  };
  m.start();
  const feed = m.beginLine();
  await Promise.resolve();
  advance(140);
  await feed;
  assert(Math.abs(m.carriage.position.x - home) < 1e-6, "First-column alignment failed");
  const hit = m.strike("A");
  advance(44);
  assert(key.position.y < keyY && ribbon.position.y > ribbonY, "No key or ribbon motion");
  assert(m.bars.some(b => b.mesh.quaternion.angleTo(b.rest) > 0.2), "No typebar motion");
  await hit;
  capture("02-impact");
  m.step(1);
  advance(120);
  assert(m.carriage.position.x < home, "Carriage did not move");
  checkRest();
  const fast = m.strike("A");
  advance(18);
  const next = m.strike("中");
  advance(120);
  await Promise.all([fast, next]);
  checkRest();
  m.step(0);
  advance(100);
  assert(Math.abs(m.carriage.position.x - home) < 1e-6, "Backspace failed");
  const active = new Set();
  for (let i = 0; i < m.bars.length; ++i) {
    const flight = m.strike(String.fromCodePoint(0x4e00 + i));
    advance(44);
    await flight;
    const bar = m.bars.find(b => b.mesh.quaternion.angleTo(b.rest) > 0.2);
    assert(bar, "No bar in flight for " + i);
    active.add(bar.mesh.name);
  }
  advance(120);
  checkRest();
  assert(active.size === m.bars.length, "Some bars never move");
  const blank = m.strike(" ");
  advance(120);
  await blank;
  const lever = m.lever.quaternion.clone(), roll = m.platen.quaternion.clone();
  m.setPosition(0, 20);
  const carriage = m.carriageReturn(1);
  advance(60);
  assert(m.lever.quaternion.angleTo(lever) > 0.1 && m.platen.quaternion.angleTo(roll) > 0.1, "Return linkage failed");
  advance(300);
  await carriage;
  assert(Math.abs(m.carriage.position.x - home) < 1e-6, "Carriage did not return");
  const rows = ["Hello, old friend.", "今天也辛苦了。"].map(s => Array.from(s, (ch, i) => ({ ch, i, struck: false })));
  m.drawPaper(rows);
  m.setPosition(1, 14);
  advance(16);
  capture("03-typed");
  const remove = m.pullOut();
  advance(540);
  await remove;
  m.drawPaper([]);
  m.feedNewSheet();
  advance(450);
  assert(m.paperLift === 0 && m.feed > 0, "New sheet failed");
  m.setPosition(24, 2);
  m.drawPaper(Array.from({ length: 25 }, (_, i) => rows[i % 2]));
  advance(16);
  capture("06-long-sheet");
  m.drawPaper([]);
  m.stop();

  m.showSign(false);
  m.setPosition(0, 12);
  m.setYaw(-0.38);
  m.setPitch(0.035);
  m.resize(1152, 1024);
  m.frameTo(576, 615, 702);
  capture("04-hero");
  const rect = m.canvas.getBoundingClientRect();
  const point = key.getWorldPosition(m.rig.position.clone()).project(m.camera);
  const x = rect.left + (1 + point.x) * rect.width / 2;
  const y = rect.top + (1 - point.y) * rect.height / 2;
  assert(m.keyAt(x, y) === "A" && m.hitKey("A", x, y), "Key A was not clickable");
  const missed = [];
  for (const [name, key] of m.keys) {
    const p = key.getWorldPosition(m.rig.position.clone()).project(m.camera);
    const hit = m.keyAt(rect.left + (1 + p.x) * rect.width / 2, rect.top + (1 - p.y) * rect.height / 2);
    if (hit !== name) missed.push([name, hit]);
  }
  m.setYaw(0.72);
  m.setPitch(-0.22);
  m.frameTo(576, 598, 644);
  capture("05-rotated");
  assert(minNormal > 0.99 && maxNormal < 1.01, "Non-unit normals: " + minNormal + " to " + maxNormal);
  assert(missed.length === 0, "Missed keys: " + JSON.stringify(missed));

  // Keep diagnostic views independent of monitor DPI, app framing and the shots above.
  // These are fresh WebGL renders of the same materials, lights and geometry.
  if (atelier) {
    m.setYaw(-0.36);
    m.renderer.setPixelRatio(1);
    m.renderer.setSize(2880, 1620, false);
    const closeUp = (name, camera) => {
      // Camera coordinates are relative to the machine at the normal desktop rotation.
      camera.position.applyQuaternion(m.rig.quaternion);
      camera.quaternion.premultiply(m.rig.quaternion);
      camera.updateProjectionMatrix();
      capture(name, camera);
    };

    // 502 calibration from assets-src/blender/atelier/pose.json in Y-up, metre units.
    // Use an off-axis crop so the perspective across all four keyboard rows stays unchanged.
    const keys = m.camera.clone();
    keys.position.set(0.37774244, 0.40953040, 1.61030657);
    keys.up.set(-0.09272046, 0.98725726, -0.12932912);
    keys.lookAt(0.15425704, 0.26232083, 0.64677991);
    keys.fov = 2 * Math.atan(627 / 4200) * 180 / Math.PI;
    keys.setViewOffset(1254, 1254, 84, 577, 944, 531);
    closeUp("11-keys", keys.clone());

    // Same 502 lens, now frame the loaded ribbon at the lower viewing angle.
    keys.setViewOffset(1254, 1254, 345, 447, 560, 210);
    m.renderer.setSize(2240, 840, false);
    closeUp("14-guide", keys);

    // As in the Blender inspection views, unload the sheet to expose the guides and platen.
    m.paper.visible = false;
    m.renderer.setSize(2880, 2160, false);
    const basket = m.camera.clone();
    basket.clearViewOffset();
    basket.position.set(0.020, 0.506, 0.197);
    const aim = basket.position.clone().set(0, 0.188, -0.052);
    basket.lookAt(aim);
    basket.aspect = 4 / 3;
    basket.fov = 2 * Math.atan(0.116 / basket.aspect / basket.position.distanceTo(aim)) * 180 / Math.PI;
    closeUp("12-basket", basket);

    // 503 plan view. A separate orthographic camera preserves the spacing of keys and bars.
    m.setYaw(0);
    const top = m.studioLights.key.shadow.camera.clone();
    Object.assign(top, { left: -0.25, right: 0.25, top: 0.25, bottom: -0.25 });
    top.position.set(0, 1.3, -0.027);
    top.up.set(0, 0, -1);
    top.lookAt(0, 0.166, -0.027);
    m.renderer.setSize(2560, 2560, false);
    closeUp("13-top", top);
  }
  assert(m.renderer.getContext().getError() === 0, "WebGL error");
  return { images, report: { calls, triangles, border, visibility, nickelRoughness: [...nickel], minNormal, maxNormal, missed, keys: [...m.keys.keys()], bars: m.bars.length, movingBars: active.size,
    materials: [...materialNames], textures: [...maps], webgl: m.renderer.getContext().getParameter(0x1f02) } };
}

async function checkBundle(directory) {
  const dir = path.join(path.resolve(directory), "Contents/Resources/app.asar/dist");
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, frame: false,
    transparent: true, backgroundColor: "#00000000", webPreferences: {
      backgroundThrottling: false, sandbox: true, contextIsolation: true, preload: path.join(dir, "preload.js") } });
  const errors = [];
  const contents = win.webContents;
  contents.setAudioMuted(true);
  contents.on("console-message", ({ level, message }) => { if (level === "error") errors.push(message); });
  await win.loadFile(path.join(dir, "windows/typewriter/typewriter.html"));
  const show = () => contents.send("typewriter:show", {
    friends: [], lastTo: null, draft: "", volume: 0, sound: { soundPack: "typewriter", ambient: false },
    online: false, ui: { corner: "right", pos: null, yaw: -0.36, pitch: 0.105, zoom: 1.15 }
  });
  const snapshot = async (name, delay) => {
    await new Promise(r => setTimeout(r, delay));
    const result = await contents.capturePage(undefined, { stayHidden: true });
    if (result.isEmpty()) throw new Error("Empty bundle screenshot: " + name);
    fs.writeFileSync(path.join(out, name + ".png"), result.toPNG());
  };
  show();
  await snapshot("07-app", 1400);
  await contents.executeJavaScript(`{
    const input = document.querySelector('#input');
    input.value = "Hello,\\n你好。";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }`);
  await snapshot("08-input", 2200);
  await contents.executeJavaScript(`{
    const box = document.querySelector('#box');
    const r = box.getBoundingClientRect();
    box.dispatchEvent(new WheelEvent('wheel', { deltaY: -90, clientX: r.left + r.width * .62,
      clientY: r.top + r.height * .8, ctrlKey: true, bubbles: true, cancelable: true }));
    if (box.getBoundingClientRect().width <= r.width) throw new Error("Zoom did not change");
  }`);
  await snapshot("10-zoom", 420);
  let draft;
  ipcMain.once("typewriter:hide", (_event, state) => { draft = state.draft; });
  contents.send("typewriter:collapse");
  await snapshot("09-mini", 800);
  if (draft !== "Hello,\n你好。") throw new Error("Unexpected draft: " + JSON.stringify(draft));
  if (errors.length) throw new Error(errors.join("\n"));
  win.destroy();
}

async function main() {
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (_, cb) => cb({ cancel: true }));
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(path.join(root, "src/windows/typewriter/img"), path.join(temp, "img"), { recursive: true });
  fs.writeFileSync(path.join(temp, "check.html"),
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' data: blob:; connect-src \'self\' blob: data:"><script src="machine.js"></script><body></body>');
  await build({
    absWorkingDir: root, entryPoints: ["src/windows/typewriter/machine3d.ts"],
    bundle: true, platform: "browser", format: "iife", globalName: "machineModule",
    loader: { ".glb": "binary" }, plugins: [{ name: "check-model", setup(b) { b.onResolve({ filter: /typewriter\.glb$/ }, () => ({ path: model })); } }],
    outfile: path.join(temp, "machine.js")
  });
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false, sandbox: true } });
  const errors = [];
  win.webContents.on("console-message", ({ level, message }) => { if (level === "error") errors.push(message); });
  await win.loadFile(path.join(temp, "check.html"));
  const { images, report } = await win.webContents.executeJavaScript('(' + testRenderer.toString() + ')(' + (process.env.DESK_TEST_NO_BATCH === '1') + ')');
  if (errors.length) throw new Error(errors.join("\n"));
  for (const [name, b64] of Object.entries(images)) fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(b64, "base64"));
  win.destroy();
  if (process.argv[4]) {
    const dist = path.join(path.resolve(process.argv[4]), "Contents/Resources/app.asar/dist/windows/typewriter");
    if (!fs.readFileSync(path.join(dist, "typewriter.js")).includes(fs.readFileSync(model).toString("base64"))) {
      throw new Error("Packaged renderer contains a different model");
    }
    await checkBundle(process.argv[4]);
    report.packagedRenderer = "Loaded, typed, zoomed, collapsed and restored draft text to IPC";
  }
  report.electron = process.versions.electron;
  report.sha256 = require("node:crypto").createHash("sha256").update(fs.readFileSync(model)).digest("hex");
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log(out, report);
}
const timeout = setTimeout(() => { console.error("Renderer timed out"); app.exit(1); }, 90000);
main().then(() => { clearTimeout(timeout); require("esbuild").stop(); setTimeout(() => app.quit(), 250); }, err => { console.error(err); app.exit(1); });
app.once("quit", () => fs.rmSync(temp, { recursive: true, force: true }));
