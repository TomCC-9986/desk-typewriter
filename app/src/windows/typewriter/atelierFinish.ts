import * as THREE from "three";

/**
 * The room only appears in reflections. Its window is on the left, broken up by
 * stiles, with a much lower luminance on the desk and the opposite wall.
 * Bake once into the filtered environment, never draw the room in the widget.
 */
export function windowRoom(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x473931);
  function panel(x: number, y: number, z: number, w: number, h: number, rgb: number, gain: number) {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
      color: new THREE.Color(rgb).multiplyScalar(gain), side: THREE.DoubleSide,
    }));
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    scene.add(light);
    return light;
  }
  panel(0, -1.5, 0, 14, 12, 0x926f52, 0.37);
  panel(0, 3.4, 0, 9, 9, 0xffedda, 0.24);
  panel(0, 0.4, -3.1, 6, 3.8, 0xffe9ca, 0.135);
  panel(0, 0.25, 3.6, 7, 2.9, 0xbaa291, 0.13);
  // Sash window. The two upper panes pick up the turned edge of the bonnet.
  for (let i = 0; i < 3; ++i) {
    for (let j = 0; j < 2; ++j) {
      const pane = panel(-2.8, 0.57 + j * 1.65, 0.15 + (i - 1) * 0.91,
        0.85, 1.57, j ? 0xfffdf5 : 0xffeddf, (j ? 5.5 : 3.3) * [0.74, 1.0, 0.83][i]);
      pane.rotation.set(0, Math.PI / 2, 0);
    }
  }
  panel(-2.28, 1.28, 0.84, 0.18, 2.22, 0xfff5df, 21);
  panel(-2.34, 0.98, -0.68, 0.29, 1.17, 0xfff8f1, 68);
  panel(-2.34, 1.04, -0.28, 0.32, 1.15, 0xfff5de, 38);
  panel(-1.89, 0.52, 1.64, 0.7, 0.41, 0xffefd9, 5.4);
  panel(-1.96, 2.8, 0.6, 1.18, 0.5, 0xfff9f1, 3.7);
  panel(-1.05, 0.93, -2.3, 0.72, 0.15, 0xfffcf7, 6.5);
  panel(-1.65, 1.1, 0.29, 0.17, 0.97, 0xfffaf4, 41);
  panel(-1.4, 0.85, -2.4, 1.62, 0.16, 0xffedde, 3.6);
  panel(2.55, 0.45, 0.65, 0.19, 3.3, 0xfff6f0, 7);
  panel(2.0, 0.88, -1.81, 0.84, 1.64, 0xf8f2ef, 0.65);
  panel(-0.21, -0.25, 2.9, 2.7, 0.4, 0xffe6c7, 1.1);
  // Narrow ceiling and wall bounces break up the return lever and polished guides.
  panel(1.05, 2.12, 0.79, 1.48, 0.22, 0xfff2d9, 5.9);
  panel(1.44, 0.97, 1.88, 0.55, 0.48, 0xf3f3e6, 1.32);
  panel(0.31, 0.98, -2.45, 0.17, 0.69, 0xfff1d7, 2.35);
  panel(-2.18, 0.53, -1.79, 0.28, 0.58, 0xfff9e7, 21.0);
  panel(-0.6, 2.35, -1.5, 0.23, 0.74, 0xfff3db, 4.7);
  panel(0.72, 0.13, 2.9, 1.41, 0.78, 0x1b120e, 1);
  panel(-0.86, 0.68, 2.64, 0.56, 1.56, 0xffebdb, 0.78);
  return scene;
}

/** The red channel describes hairlines along the rolling direction. Green
 * adds pitting independent of the grain. Mips average both out at widget size. */
function brushedMetal(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 3172;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < size; y++) {
    const strokes = Array.from({ length: 16 }, random);
    const line = random();
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      const j = x >> 4, f = x / 16 - j;
      data[i] = 255 * (line * .37 + .63 * THREE.MathUtils.lerp(strokes[j], strokes[(j + 1) % 16], f));
      data[i + 1] = 255 * random();
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

type Standard = THREE.MeshStandardMaterial;

/** Keep shared glTF materials shared, including the separate set of thin key linkages. */
export function finishLibrary(maxAnisotropy: number) {
  const brushed = brushedMetal();
  const materials = new Map<string, Standard>();
  return (mesh: THREE.Mesh): Standard => {
    const src = mesh.material as Standard;
    const keyArm = src.name === "A2.nickel" && !!mesh.parent?.parent?.name.startsWith("key_");
    const fork = src.name === "A2.Guide" && mesh.parent?.parent?.name === "type_guide";
    const id = src.uuid + (keyArm ? ":stem" : fork ? ":fork" : "");
    const cached = materials.get(id);
    if (cached) return cached;
    const mat = src.clone();
    // Back-face shadow casting on the opaque shells prevents
    // the PCF filter from printing its tap pattern onto sunlit shallow curves.
    mat.shadowSide = THREE.BackSide;
    materials.set(id, mat);
    // The clearcoat extension on these surfaces makes GLTFLoader choose MeshPhysicalMaterial.
    const p = mat as THREE.MeshPhysicalMaterial;
    for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
      if (tex) tex.anisotropy = Math.min(maxAnisotropy, 8);
    }
    const type = src.name.slice(3);
    switch (type) {
      case "Case":
      case "Bonnet":
      case "mint":
        // Thin varnish shares the orange peel of the baked enamel. Keep the metal exposed at chips.
        p.color.multiply(new THREE.Color(0.82, 0.875, 0.81));
        p.roughness *= 0.87;
        p.clearcoat = 0.83;
        p.clearcoatRoughness = 0.152;
        if (p.normalMap) {
          p.normalScale.setScalar(0.49);
          p.clearcoatNormalMap = p.normalMap;
          p.clearcoatNormalScale.setScalar(0.37);
        }
        break;
      case "keyfaces":
      case "cream":
        mat.color.multiply(new THREE.Color(1.05, 0.938, 0.765));
        p.clearcoat = type === "keyfaces" ? 0.39 : 0.23;
        p.clearcoatRoughness = type === "keyfaces" ? 0.185 : 0.25;
        p.roughness = 0.325;
        break;
      case "bakelite":
        mat.color.set(0x5d4e41);
        p.roughness = 0.34;
        p.clearcoat = 0.3;
        p.clearcoatRoughness = 0.24;
        break;
      case "well":
        // The deep felt-lined key well gets little room light between the rows.
        mat.color.set(0x171210);
        mat.envMapIntensity = 0.41;
        mat.roughness = 0.86;
        break;
      case "graphite": mat.color.set(0x51493e); mat.roughness = 0.42; break;
      case "chrome": mat.color.set(0xe1d9cb); mat.roughness = 0.157; break;
      case "steel": mat.color.set(0x999185); mat.roughness = 0.35; break;
      case "nickel":
        mat.roughness = keyArm ? 0.404 : 0.245;
        mat.color.set(keyArm ? 0xa89079 : 0xc7b89e);
        break;
      case "Oxide": mat.color.set(0x564b46); mat.roughness = 0.5; break;
      case "Guide": mat.color.set(fork ? 0xb4a490 : 0x80705f); mat.roughness = fork ? 0.35 : 0.43; break;
      case "Patinated": mat.color.set(0x87766a); mat.roughness = 0.32; break;
      case "Blued": mat.color.set(0x70675b); mat.roughness = 0.34; break;
      case "red": mat.color.set(0x921e1c); break;
    }
    const isMetal = ["chrome", "nickel", "steel", "graphite", "bronze", "Oxide", "Guide", "Patinated", "Blued"].includes(type);
    const isBand = type === "red" || type === "black";
    const isPaint = type === "Case" || type === "Bonnet";
    const isKey = type === "keyfaces";
    const isApron = type === "mint";
    mat.customProgramCacheKey = () => "atelier-" + (type === "Guide" ? "cast" : isMetal ? "metal" : isPaint ? "paint" : isKey ? "keys" : isApron ? "mint" : isBand ? "ribbon" : "plain");
    // COLOR_0 stores hemispherical visibility; the direct light has a separate, animated shadow map.
    mat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <color_fragment>", "")
        .replace("#include <aomap_fragment>", `
          // Account for distance across the width of the machine. The shadowed
          // directional light approximates a broad window about a metre to the left.
          vec3 worldPos = cameraPosition - (vViewPosition * mat3(viewMatrix));
          vec3 lightDelta = worldPos - vec3(-.95, .865, .33);
          float windowFalloff = clamp(1.55 / dot(lightDelta, lightDelta), .72, 1.42);
          reflectedLight.directDiffuse *= windowFalloff;
          reflectedLight.indirectDiffuse *= 0.405;
          #ifdef USE_COLOR
            float visibility = vColor.r;
            reflectedLight.indirectDiffuse *= visibility;
            reflectedLight.indirectSpecular *= visibility * visibility;
            #ifdef USE_CLEARCOAT
              clearcoatSpecularIndirect *= visibility;
            #endif
          #endif
          // Direct lights have effectively zero angular size in Three. The reflection
          // of the real, finite light source comes mainly from the filtered room.
          reflectedLight.directSpecular *= 0.13;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect *= 0.06;
          #endif
        `)
        .replace("#include <tonemapping_fragment>", `
          #include <tonemapping_fragment>
          gl_FragColor.rgb = pow(max(gl_FragColor.rgb, vec3(0.0)) * 5.55, vec3(1.115)) * 0.18;
        `);
      if (isApron) {
        // Estimate how much of the window reaches the recessed vertical apron under the lip.
        // This broad falloff supplements short-range vertex AO on the single 302 mm face.
        shader.vertexShader = "varying vec3 castingPos;\n" + shader.vertexShader
          .replace("#include <begin_vertex>", "#include <begin_vertex>\ncastingPos = position;");
        shader.fragmentShader = "varying vec3 castingPos;\n" + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_fragment>", `
          #include <lights_physical_fragment>
          float underLid = smoothstep(.046, .049, castingPos.z) * (1.0 - smoothstep(.058, .061, castingPos.z));
          float aperture = smoothstep(.09, .142, castingPos.y);
          material.diffuseColor *= mix(1.0, .045 + .51 * aperture, underLid);
          material.clearcoat *= 1.0 - .8 * underLid;
        `);
      }
      if (isMetal) {
        // The rest geometry supplies coordinates even for moving and batched components.
        shader.uniforms.brushing = { value: brushed };
        shader.vertexShader = "varying vec3 metalPos; varying vec3 metalN;\n" + shader.vertexShader
          .replace("#include <begin_vertex>", `
            #include <begin_vertex>
            metalPos = position / 0.039;
            metalN = normal;
          `);
        shader.fragmentShader = "varying vec3 metalPos; varying vec3 metalN; uniform sampler2D brushing;\n" + shader.fragmentShader
          .replace("#include <roughnessmap_fragment>", `
            #include <roughnessmap_fragment>
            vec3 w = pow(abs(metalN), vec3(4.0));
            w /= max(0.001, w.x + w.y + w.z);
            vec2 fleck = w.x * texture2D(brushing, metalPos.zy).rg
                       + w.y * texture2D(brushing, metalPos.xz).rg
                       + w.z * texture2D(brushing, metalPos.xy).rg - .5;
            float tooth = dot(fleck, vec2(.84,.47));
            roughnessFactor = clamp(roughnessFactor * (1.0 + tooth * 0.64), .12, .7);
            diffuseColor.rgb *= 1.0 + tooth * .23;
            ${type === "Guide" ? `
              // Pitted cast face, with both the fine tooth and slower tarnish retained at close range.
              vec2 castingUV = metalPos.xz + vec2(0.0, .4 * metalPos.y);
              float patina = texture2D(brushing, mat2(.84,.54,-.54,.84) * castingUV * .23).g - .5;
              float grain = texture2D(brushing, castingUV * .63).g - .5;
              diffuseColor.rgb *= 1.0 + .118 * patina + .19 * grain;
              roughnessFactor = clamp(roughnessFactor + .105 * grain + .062 * patina, .24, .69);
            ` : ""}
          `);
      }
      if (isBand) {
        shader.uniforms.brushing = { value: brushed };
        shader.vertexShader = "varying vec2 weaveUV;\n" + shader.vertexShader
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nweaveUV = position.xy / .045;");
        shader.fragmentShader = "varying vec2 weaveUV; uniform sampler2D brushing;\n" + shader.fragmentShader
          .replace("#include <roughnessmap_fragment>", `
            #include <roughnessmap_fragment>
            vec2 warp = texture2D(brushing, weaveUV).rg - .5;
            diffuseColor.rgb *= 1.0 + dot(warp, vec2(.26,.3));
            roughnessFactor += .12 * warp.r;
          `);
      }
      if (isPaint) {
        shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_fragment>", `
          #include <lights_physical_fragment>
          // Exposed primer has a rough broken edge, without a layer of varnish.
          float intact = 1.0 - smoothstep(0.1, 0.5, metalnessFactor);
          material.clearcoat *= intact;
          material.diffuseColor *= 1.0 + (roughnessFactor - .28) * .53;
          material.clearcoatRoughness = clamp(material.clearcoatRoughness + (roughnessFactor - 0.28) * 1.55, 0.09, 1.0);
        `);
      }
      if (isKey) {
        shader.uniforms.brushing = { value: brushed };
        shader.fragmentShader = "uniform sampler2D brushing;\n" + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
          "diffuseColor *= texture2D(map, vMapUv, -.38);").replace("#include <roughnessmap_fragment>", `
          #include <roughnessmap_fragment>
          // Dish and rolled rim occupy an atlas cell. The lower-right run contains all skirts.
          vec2 tile = vec2(vMapUv.x, 1.0 - vMapUv.y) * vec2(8., 6.);
          float skirt = step(3., tile.x) * (1.0 - step(1., tile.y));
          vec2 unit = abs(fract(tile)-.5) / vec2(.36,.32);
          float radius = pow(dot(unit*unit, unit*unit), .25);
          float face = (1.0 - skirt) * (1.0 - smoothstep(.83, 1.025, radius));
          float ink = 1.0 - smoothstep(.05, .37, diffuseColor.r);
          float fine = texture2D(brushing, vMapUv * vec2(4.25,3.2)).g - .5;
          float aged = texture2D(brushing, vMapUv * vec2(.88,.66)).g - .5;
          float rim = (1.0 - face) * (1.0 - skirt);
          // Wear follows the perimeter of the finger cup. Vary it per key from the atlas.
          float shoulder = (1.0 - skirt) * smoothstep(.59, .83, radius) * (1.0 - smoothstep(.83, 1.04, radius));
          float speckle = texture2D(brushing, vMapUv * vec2(1.71,1.29)).g - .5;
          // Slight age variation at the rolled lower edge and the pressed parting line.
          float lowerEdge = 1.0 - smoothstep(.10, .37, tile.y);
          float seam = 1.0 - smoothstep(.004, .026, abs(tile.y-.153));
          roughnessFactor += .076 * skirt + .15 * ink - .06 * face - .092 * rim + .14 * fine;
          diffuseColor.rgb += vec3(.008,.005,.002) * ink;
          diffuseColor.rgb *= 1.0 + (aged * .10 + fine * .14) * (.55 + rim);
          diffuseColor.rgb *= 1.0 + .21 * rim;
          diffuseColor.rgb *= 1.0 - skirt * (.14 * lowerEdge + .095 * seam);
          diffuseColor.rgb *= 1.0 - .082 * face - (.112 + .23 * speckle) * shoulder;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(.78,.68,.59), skirt * (1.0 - .31 * tile.y));
        `).replace("#include <lights_physical_fragment>", `
          #include <lights_physical_fragment>
          material.clearcoat *= 1.0 - .55 * ink - .54 * skirt;
          material.clearcoatRoughness = clamp(material.clearcoatRoughness + .075 * skirt - .04 * rim, .12, 1.);
        `);
      }
    };
    return mat;
  };
}
