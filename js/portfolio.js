(() => {
    'use strict';

    const workspace = document.querySelector('#my');
    const stage = document.querySelector('.workspace-sticky');
    const scene = document.querySelector('.desk-scene');
    const sceneImage = document.querySelector('.scene-fallback');
    const screen = document.querySelector('.monitor-screen');
    const skillTransfer = document.querySelector('.skill-transfer');
    const flightItems = [...skillTransfer.querySelectorAll('.skill-flight-item')];
    const desktopTools = document.querySelector('.desktop-tools');
    const skillTools = [...desktopTools.querySelectorAll('.skill-tool')];
    const copy = document.querySelector('.workspace-copy');
    const header = document.querySelector('.workspace-header');
    const bottom = document.querySelector('.workspace-bottom');
    const step = document.querySelector('.scene-step');
    const progressBar = document.querySelector('.scene-progress span');
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = value => Math.max(0, Math.min(1, value));
    const range = (value, start, end) => clamp((value - start) / (end - start));
    const smooth = value => value * value * (3 - 2 * value);
    const mix = (from, to, amount) => from + (to - from) * amount;
    let geometry;
    let queued = false;
    let desktopReady = false;
    let displayedProgress = null;
    let lastTime = 0;
    let lastFrame = -1;
    let frames = [];
    let loadingSequence = false;
    const CAMERA_START = .08;
    const CAMERA_END = .48;
    const SCREEN_START = CAMERA_END;
    const SCREEN_END = .86;
    const DESKTOP_BLEND_START = .83;
    const CAMERA_VIEW = { width: 1014, height: 554 };
    const FINAL_DISPLAY_QUAD = [[672,151],[1178,149],[1175,430],[669,427]];
    // Keep one fixed-layout desktop attached to the camera. The interactive desktop
    // stays at viewport size and appears only after the physical display fills it.
    const cameraScreen = screen.cloneNode(true);
    cameraScreen.className = 'monitor-preview';
    cameraScreen.removeAttribute('id');
    cameraScreen.inert = true;
    cameraScreen.setAttribute('aria-hidden', 'true');
    cameraScreen.querySelectorAll('[id], [data-project], [href]').forEach(element => {
        element.removeAttribute('id');
        element.removeAttribute('data-project');
        element.removeAttribute('href');
    });
    cameraScreen.querySelectorAll('button, a').forEach(element => { element.tabIndex = -1; });
    cameraScreen.style.width = `${CAMERA_VIEW.width}px`;
    cameraScreen.style.height = `${CAMERA_VIEW.height}px`;
    screen.before(cameraScreen);
    const cameraSkillTools = [...cameraScreen.querySelectorAll('.skill-tool')];
    const screenCover = document.createElement('div');
    screenCover.className = 'monitor-transition';
    screenCover.setAttribute('aria-hidden', 'true');
    screen.before(screenCover);
    // Drawing decoded originals synchronously avoids a delayed <img src> paint
    // while the HTML display has already moved to the next camera pose.
    const sceneCanvas = document.createElement('canvas');
    sceneCanvas.className = 'scene-frame';
    sceneCanvas.width = 1312;
    sceneCanvas.height = 1199;
    sceneCanvas.hidden = true;
    sceneCanvas.setAttribute('aria-hidden', 'true');
    const sceneContext = sceneCanvas.getContext('2d', { alpha: true });
    scene.append(sceneCanvas);
    // One canonical sequence. frame-005 is the user's unchanged view-04 reference.
    const CAMERA_KEYFRAMES = [0, .105, .13, .16, .20, .24, .27, .30, .33, .36, .39, .42, .45, CAMERA_END]
        .map((at, index) => ({ at, src: `img/camera/frame-${String(index + 1).padStart(3, '0')}.png` }));
    let activeCameraKeyframes = CAMERA_KEYFRAMES;
    const FRAME_SOURCES = CAMERA_KEYFRAMES.map(frame => frame.src);
    // Native-image pixel coordinates: top-left, top-right, bottom-right, bottom-left.
    // Project the existing HTML desktop into each newly exposed display.
    const MONITOR_QUADS = {
        'img/camera/frame-007.png': [[943,154],[960,172],[951,452],[932,426]],
        'img/camera/frame-008.png': [[916,148],[980,157],[963,460],[898,415]],
        'img/camera/frame-009.png': [[897,152],[1034,131],[1007,450],[875,406]],
        'img/camera/frame-010.png': [[842,147],[1090,151],[1055,457],[817,409]],
        'img/camera/frame-011.png': [[747,158],[1116,128],[1085,457],[724,415]],
        'img/camera/frame-012.png': [[727,145],[1141,127],[1122,447],[713,420]],
        'img/camera/frame-013.png': [[701,145],[1147,135],[1143,443],[692,428]],
        'img/camera/frame-014.png': FINAL_DISPLAY_QUAD
    };
    // Visible display inside the final full-resolution shoulder view.
    const DISPLAY = { x: 671 / 1312, y: 149.5 / 1199, width: 507 / 1312, height: 277 / 1199 };

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.decoding = 'async';
            image.onload = async () => {
                try { await image.decode(); } catch { /* onload already supplied the bitmap. */ }
                resolve(image);
            };
            image.onerror = () => reject(new Error(`Unable to load ${src}`));
            image.src = src;
        });
    }

    function paintSequence(progress) {
        if (!frames.length) return;
        const camera = smooth(range(progress, CAMERA_START, CAMERA_END));
        // Each source is a complete original-size image, never a small atlas crop.
        // Draw one sharp original at its native resolution, in the same render as its display.
        let index = 0;
        for (let candidate = 1; candidate < frames.length; candidate++) {
            if (progress + .0001 < activeCameraKeyframes[candidate].at) break;
            index = candidate;
        }
        if (index !== lastFrame || (sceneContext && sceneCanvas.hidden)) {
            const image = frames[index];
            if (sceneContext) {
                sceneContext.clearRect(0, 0, sceneCanvas.width, sceneCanvas.height);
                sceneContext.drawImage(image, 0, 0);
                sceneCanvas.hidden = false;
                sceneImage.style.opacity = '0';
            } else {
                sceneImage.src = image.src;
            }
            sceneCanvas.dataset.frame = String(index);
            scene.dataset.frame = String(index);
            scene.dataset.sourceWidth = String(image.naturalWidth);
            scene.dataset.sourceHeight = String(image.naturalHeight);
            lastFrame = index;
        }
        scene.dataset.cameraAngle = (camera * 90).toFixed(1);
    }

    async function preloadSequence() {
        if (loadingSequence || frames.length) return;
        loadingSequence = true;
        try {
            const images = await Promise.all(FRAME_SOURCES.map(loadImage));
            const reference = images[0];
            if (images.some(image => image.naturalWidth !== reference.naturalWidth || image.naturalHeight !== reference.naturalHeight)) {
                throw new Error('Camera images must match the original image resolution');
            }
            frames = images;
            stage.dataset.orbitState = 'ready';
            stage.dataset.orbitFrames = String(images.length);
            stage.dataset.orbitInterpolation = 'native-resolution';
            scene.dataset.renderer = sceneContext ? 'native-canvas' : 'native-image';
        } catch {
            frames = await Promise.all([loadImage(FRAME_SOURCES[0]), loadImage(FRAME_SOURCES[FRAME_SOURCES.length - 1])]);
            activeCameraKeyframes = [CAMERA_KEYFRAMES[0], CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1]];
            stage.dataset.orbitState = 'fallback';
        } finally {
            loadingSequence = false;
            lastFrame = -1;
            queueRender();
        }
    }
    function setDesktopReady(ready) {
        if (desktopReady === ready && screen.inert === !ready) return;
        desktopReady = ready;
        screen.inert = !ready;
        screen.setAttribute('aria-hidden', String(!ready));
    }

    function projectDesktop(points, width, height) {
        const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] = points;
        const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
        const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
        const denominator = dx1 * dy2 - dx2 * dy1;
        const g = Math.abs(denominator) > .00001 ? (dx3 * dy2 - dx2 * dy3) / denominator : 0;
        const h = Math.abs(denominator) > .00001 ? (dx1 * dy3 - dx3 * dy1) / denominator : 0;
        const matrix = [
            (x1 - x0 + g * x1) / width, (y1 - y0 + g * y1) / width, 0, g / width,
            (x3 - x0 + h * x3) / height, (y3 - y0 + h * y3) / height, 0, h / height,
            0, 0, 1, 0, x0, y0, 0, 1
        ];
        return `matrix3d(${matrix.join(',')})`;
    }

    function renderSkills(progress) {
        const settled = progress >= .46 || motionPreference.matches;
        skillTransfer.style.visibility = settled ? 'hidden' : 'visible';
        skillTransfer.setAttribute('aria-hidden', String(settled));
        skillTransfer.style.setProperty('--caption-opacity', 1 - smooth(range(progress, .18, .28)));
        desktopTools.style.setProperty('--dock-shell-opacity', smooth(range(progress, .28, .43)));
        if (settled) {
            skillTools.forEach(tool => { tool.style.opacity = '1'; });
            cameraSkillTools.forEach(tool => { tool.style.opacity = '1'; });
            return;
        }
        // Measure the actual projected dock once after the screen has been positioned.
        // Hidden destination icons retain their layout, including perspective and mobile sizing.
        const destinations = cameraSkillTools.map(tool => tool.getBoundingClientRect());
        flightItems.forEach((item, index) => {
            const origin = geometry.skills[index];
            const target = destinations[index];
            const amount = smooth(range(progress, .27 + index * .007, .40 + index * .007));
            const x = (target.x + target.width / 2 - origin.x) * amount;
            const arc = Math.sin(Math.PI * amount) * Math.min(geometry.height * .09, 72);
            const y = (target.y + target.height / 2 - origin.y) * amount - arc;
            const scaleX = mix(1, Math.max(.01, target.width / origin.width), amount);
            const scaleY = mix(1, Math.max(.01, target.height / origin.height), amount);
            const handoff = smooth(range(amount, .86, 1));
            item.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scaleX}, ${scaleY})`;
            item.style.opacity = String(1 - handoff);
            skillTools[index].style.opacity = String(handoff);
            cameraSkillTools[index].style.opacity = String(handoff);
        });
    }

    function measure() {
        const width = stage.clientWidth;
        const height = stage.clientHeight;
        const sceneStyle = window.getComputedStyle(scene);
        const sceneWidth = parseFloat(sceneStyle.width);
        const sceneHeight = parseFloat(sceneStyle.height);
        const anchorX = parseFloat(sceneStyle.left);
        const anchorY = parseFloat(sceneStyle.top);
        const left = (Number.isFinite(anchorX) ? anchorX : scene.offsetLeft) - sceneWidth / 2;
        const top = (Number.isFinite(anchorY) ? anchorY : scene.offsetTop) - sceneHeight / 2;
        const focusX = sceneWidth * (DISPLAY.x + DISPLAY.width / 2);
        const focusY = sceneHeight * (DISPLAY.y + DISPLAY.height / 2);
        const approachScale = 1.12;
        const approachLeft = left - focusX * (approachScale - 1);
        const approachTop = top - focusY * (approachScale - 1);
        const coverScale = Math.max(width / (sceneWidth * DISPLAY.width),
            height / (sceneHeight * DISPLAY.height)) * 1.03;
        const skillBounds = skillTransfer.getBoundingClientRect();
        const stageBounds = stage.getBoundingClientRect();
        const skills = flightItems.map(item => ({
            x: skillBounds.left - stageBounds.left + item.offsetLeft + item.offsetWidth / 2,
            y: skillBounds.top - stageBounds.top + item.offsetTop + item.offsetHeight / 2,
            width: item.offsetWidth,
            height: item.offsetHeight
        }));
        geometry = {
            width, height, sceneWidth, sceneHeight, left, top, skills,
            focusX, focusY, approachScale, coverScale, approachLeft, approachTop,
            screenLeft: approachLeft + sceneWidth * DISPLAY.x * approachScale,
            screenTop: approachTop + sceneHeight * DISPLAY.y * approachScale,
            screenWidth: sceneWidth * DISPLAY.width * approachScale,
            screenHeight: sceneHeight * DISPLAY.height * approachScale,
            workspaceTop: workspace.getBoundingClientRect().top + window.scrollY,
            workspaceDistance: Math.max(1, workspace.offsetHeight - height)
        };
        queueRender();
    }

    function render(time) {
        queued = false;
        if (!geometry) return;
        if (motionPreference.matches) {
            sceneCanvas.hidden = true;
            sceneImage.style.opacity = '1';
            scene.style.opacity = '1';
            cameraScreen.style.visibility = 'hidden';
            screenCover.style.visibility = 'hidden';
            screen.style.opacity = '1';
            screen.style.visibility = 'visible';
            if (lastFrame !== 0) {
                sceneImage.src = FRAME_SOURCES[0];
                scene.dataset.frame = '0';
                scene.dataset.cameraAngle = '0.0';
                lastFrame = 0;
            }
            setDesktopReady(true);
            renderSkills(1);
            header.inert = false;
            bottom.inert = false;
            displayedProgress = null;
            lastTime = 0;
            return;
        }
        const g = geometry;
        const targetProgress = clamp((window.scrollY - g.workspaceTop) / g.workspaceDistance);
        const elapsed = lastTime ? Math.min(time - lastTime, 64) : 16;
        lastTime = time;
        if (displayedProgress === null) displayedProgress = targetProgress;
        // Time-based damping keeps mouse wheels, trackpads and reverse scroll consistent.
        displayedProgress = mix(displayedProgress, targetProgress, 1 - Math.exp(-elapsed / 65));
        if (Math.abs(displayedProgress - targetProgress) < .00002) displayedProgress = targetProgress;
        const progress = displayedProgress;
        const zoom = smooth(range(progress, SCREEN_START, SCREEN_END));
        copy.style.opacity = 1 - smooth(range(progress, .06, .16));
        header.style.opacity = 1 - smooth(range(progress, CAMERA_END, .64));
        header.inert = progress > .63;
        bottom.style.opacity = 1 - smooth(range(progress, .24, .39));
        bottom.inert = progress > .38;
        paintSequence(progress);

        const approach = smooth(range(progress, .24, CAMERA_END));
        const scale = progress < CAMERA_END
            ? mix(1, g.approachScale, approach)
            : mix(g.approachScale, g.coverScale, zoom);
        const camera = smooth(range(progress, CAMERA_START, CAMERA_END));
        const drift = Math.sin(camera * Math.PI);
        const cameraX = drift * g.sceneWidth * .01;
        const cameraY = -drift * g.sceneHeight * .02;
        const centerX = mix(g.screenLeft + g.screenWidth / 2, g.width / 2, zoom);
        const centerY = mix(g.screenTop + g.screenHeight / 2, g.height / 2, zoom);
        const sceneX = progress < CAMERA_END ? g.left - g.focusX * (scale - 1) + cameraX : centerX - g.focusX * scale;
        const sceneY = progress < CAMERA_END ? g.top - g.focusY * (scale - 1) + cameraY : centerY - g.focusY * scale;
        scene.style.transform = `translate3d(${sceneX - g.left - g.sceneWidth / 2}px, ${sceneY - g.top - g.sceneHeight / 2}px, 0) scale(${scale})`;
        const activeFrame = activeCameraKeyframes[lastFrame];
        const quad = activeFrame ? MONITOR_QUADS[activeFrame.src] : null;
        const points = (quad || FINAL_DISPLAY_QUAD).map(([x,y]) => [sceneX + x / 1312 * g.sceneWidth * scale,
            sceneY + y / 1199 * g.sceneHeight * scale]);
        cameraScreen.style.transform = projectDesktop(points, CAMERA_VIEW.width, CAMERA_VIEW.height);
        cameraScreen.dataset.frame = String(lastFrame);
        const screenVisible = Boolean(quad) || progress >= SCREEN_START;
        const coverOpacity = smooth(range(progress, .80, DESKTOP_BLEND_START));
        const desktopOpacity = smooth(range(progress, DESKTOP_BLEND_START, SCREEN_END));
        // Clear the camera layout against the screen's own background before the
        // responsive layout enters, so the two sets of text never overlap.
        cameraScreen.style.visibility = screenVisible && coverOpacity < 1 ? 'visible' : 'hidden';
        cameraScreen.style.opacity = String(1 - coverOpacity);
        scene.style.opacity = String(1 - coverOpacity);
        screenCover.style.visibility = progress > .80 && desktopOpacity < 1 ? 'visible' : 'hidden';
        screenCover.style.opacity = String(coverOpacity);
        screen.style.visibility = progress >= DESKTOP_BLEND_START ? 'visible' : 'hidden';
        screen.style.opacity = String(desktopOpacity);
        renderSkills(progress);
        setDesktopReady(progress >= SCREEN_END - .002);
        progressBar.style.transform = `scaleX(${progress})`;
        const nextStep = progress < CAMERA_START ? '01 — THE IDEA' : progress < CAMERA_END ? '02 — TO THE SCREEN' : '03 — THE WORK';
        if (step.textContent !== nextStep) step.textContent = nextStep;
        if (displayedProgress !== targetProgress) queueRender();
    }

    function queueRender() {
        if (!queued) {
            queued = true;
            window.requestAnimationFrame(render);
        }
    }

    function visitDesktop(event) {
        event.preventDefault();
        const direct = event.currentTarget.matches('[data-desktop-shortcut]');
        const destination = motionPreference.matches
            ? screen.getBoundingClientRect().top + window.scrollY
            : geometry.workspaceTop + geometry.workspaceDistance * .97;
        if (direct) {
            displayedProgress = null;
            lastTime = 0;
        }
        window.scrollTo({ top: destination, behavior: direct || motionPreference.matches ? 'instant' : 'smooth' });
    }

    document.querySelector('.scroll-cue').addEventListener('click', visitDesktop);
    document.querySelectorAll('[data-desktop-shortcut]').forEach(link => link.addEventListener('click', visitDesktop));
    document.querySelectorAll('.pf-item').forEach(panel => {
        const back = document.createElement('a');
        back.className = 'project-return';
        back.href = '#my';
        back.textContent = '← 작업 폴더로 돌아가기';
        back.addEventListener('click', visitDesktop);
        panel.prepend(back);
    });

    // Native anchors keep the four project destinations usable without scripts.
    document.querySelectorAll('.desktop-folder[href]').forEach(folder => {
        folder.addEventListener('click', event => {
            const target = document.querySelector(folder.hash);
            if (!target || !desktopReady) return;
            event.preventDefault();
            target.scrollIntoView({ behavior: 'instant' });
            window.history.replaceState(null, '', folder.hash);
            target.setAttribute('tabindex', '-1');
            target.focus({ preventScroll: true });
        });
    });

    function closeSkillLabels() {
        skillTools.forEach(tool => tool.setAttribute('aria-expanded', 'false'));
    }
    skillTools.forEach(tool => {
        tool.addEventListener('click', () => {
            const open = tool.getAttribute('aria-expanded') !== 'true';
            closeSkillLabels();
            tool.classList.toggle('is-dismissed', !open);
            tool.setAttribute('aria-expanded', String(open));
        });
        tool.addEventListener('pointerenter', () => tool.classList.remove('is-dismissed'));
        tool.addEventListener('focus', () => tool.classList.remove('is-dismissed'));
        tool.addEventListener('blur', closeSkillLabels);
    });
    document.addEventListener('pointerdown', event => {
        if (!event.target.closest('.skill-tool')) closeSkillLabels();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closeSkillLabels();
            skillTools.forEach(tool => tool.classList.add('is-dismissed'));
        }
    });

    const dialog = document.querySelector('.my-sec-id-pop');
    const openProfile = document.querySelector('.my-sec-id-button');
    const closeProfile = document.querySelector('.profile-close');
    let previousOverflow = '';
    function closeDialog() {
        dialog.hidden = true;
        dialog.classList.remove('active');
        document.body.style.overflow = previousOverflow;
        document.querySelector('#portfolio-cont').inert = false;
        openProfile.focus({ preventScroll: true });
    }
    // Keep the dialog outside the transformed and sticky scene.
    document.body.append(dialog);
    openProfile.addEventListener('click', () => {
        previousOverflow = document.body.style.overflow;
        dialog.hidden = false;
        dialog.classList.add('active');
        document.body.style.overflow = 'hidden';
        document.querySelector('#portfolio-cont').inert = true;
        closeProfile.focus({ preventScroll: true });
    });
    closeProfile.addEventListener('click', closeDialog);
    dialog.querySelector('.black-bg').addEventListener('click', closeDialog);
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeDialog();
        if (event.key !== 'Tab') return;
        const focusable = [...dialog.querySelectorAll('button, a[href], [tabindex]')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first.focus();
        }
    });

    window.addEventListener('scroll', queueRender, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('load', measure, { once: true });
    motionPreference.addEventListener('change', measure);
    if (document.fonts) document.fonts.ready.then(measure);
    measure();
    if (!motionPreference.matches) preloadSequence();
    motionPreference.addEventListener('change', () => {
        if (!motionPreference.matches && !frames.length) preloadSequence();
    });
})();
