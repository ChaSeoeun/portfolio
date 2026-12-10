(() => {
    'use strict';
    const projectWindow = document.querySelector('#project-01');
    const folder = document.querySelector('[data-project="project-01"]');
    const scroller = projectWindow.querySelector('.project-scroll');
    const closeButton = projectWindow.querySelector('.project-close');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const tabs = [...projectWindow.querySelectorAll('[role="tab"]')];
    const navLinks = [...projectWindow.querySelectorAll('.project-nav a')];
    const sections = navLinks.map(link => projectWindow.querySelector(link.hash));
    const motionDemos = [...projectWindow.querySelectorAll('.case-motion video')];
    const demoVisibility = new Map();
    let savedOverflow = '';
    let opening = [];
    let closing = false;

    function syncMotionDemos() {
        motionDemos.forEach(video => {
            const canPreview = projectWindow.open && !closing && !document.hidden
                && !motion.matches && !navigator.connection?.saveData && demoVisibility.get(video);
            if (canPreview) video.play().catch(() => { /* Native controls remain available. */ });
            else video.pause();
        });
    }
    const demoObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => demoVisibility.set(entry.target, entry.isIntersecting && entry.intersectionRatio >= .35));
        syncMotionDemos();
    }, { root: scroller, threshold: [0, .35] });
    motionDemos.forEach(video => {
        video.muted = true;
        demoObserver.observe(video);
    });
    motion.addEventListener('change', syncMotionDemos);
    document.addEventListener('visibilitychange', syncMotionDemos);

    function originTransform() {
        const from = folder.getBoundingClientRect();
        const to = projectWindow.getBoundingClientRect();
        const scale = Math.max(.12, Math.min(.3, from.width / to.width));
        return `translate(${from.x + from.width / 2 - to.x - to.width / 2}px, ${from.y + from.height / 2 - to.y - to.height / 2}px) scale(${scale}) rotate(-4deg)`;
    }
    folder.addEventListener('click', () => {
        if (projectWindow.open || folder.closest('[inert]')) return;
        savedOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        projectWindow.classList.remove('is-closing');
        projectWindow.showModal();
        scroller.scrollTop = 0;
        updateNavigation();
        syncMotionDemos();
        if (!motion.matches) {
            opening = [
                projectWindow.animate([
                    { opacity: 0, transform: originTransform() },
                    { opacity: 1, transform: 'translateY(8px) scale(.98) rotate(.3deg)', offset: .68 },
                    { opacity: 1, transform: 'none' }
                ], { duration: 520, easing: 'cubic-bezier(.22, 1, .36, 1)' }),
                projectWindow.querySelector('.project-folder-tab').animate([
                    { transform: 'perspective(800px) rotateX(-48deg)' },
                    { transform: 'perspective(800px) rotateX(0deg)' }
                ], { duration: 480, easing: 'cubic-bezier(.22, 1, .36, 1)' }),
                projectWindow.querySelector('.project-window-body').animate([
                    { opacity: 0, transform: 'perspective(1200px) translateY(32px) rotateX(6deg)' },
                    { opacity: 1, transform: 'perspective(1200px) translateY(0) rotateX(0deg)' }
                ], { duration: 460, delay: 80, fill: 'backwards', easing: 'cubic-bezier(.22, 1, .36, 1)' })
            ];
        }
        closeButton.focus({ preventScroll: true });
    });
    function closeProject() {
        if (!projectWindow.open || closing) return;
        closing = true;
        syncMotionDemos();
        opening.forEach(animation => animation.cancel());
        opening = [];
        if (motion.matches) {
            projectWindow.close();
            return;
        }
        projectWindow.classList.add('is-closing');
        const animation = projectWindow.animate([
            { opacity: 1, transform: 'none' },
            { opacity: 0, transform: 'translateY(12px) scale(.98)' }
        ], { duration: 160, easing: 'ease-in' });
        animation.finished.then(() => projectWindow.close(), () => projectWindow.close());
    }
    closeButton.addEventListener('click', closeProject);
    projectWindow.addEventListener('cancel', event => {
        event.preventDefault();
        closeProject();
    });
    projectWindow.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            if (document.fullscreenElement && projectWindow.contains(document.fullscreenElement)) return;
            event.preventDefault();
            closeProject();
            return;
        }
        if (event.key !== 'Tab') return;
        const focusable = [...projectWindow.querySelectorAll('button, a[href], [tabindex]')]
            .filter(element => element.tabIndex >= 0 && !element.disabled && element.getClientRects().length);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
    projectWindow.addEventListener('close', () => {
        opening.forEach(animation => animation.cancel());
        opening = [];
        closing = false;
        projectWindow.classList.remove('is-closing');
        syncMotionDemos();
        document.body.style.overflow = savedOverflow;
        folder.focus({ preventScroll: true });
    });
    projectWindow.addEventListener('click', event => {
        if (event.target !== projectWindow) return;
        const bounds = projectWindow.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeProject();
    });

    function selectDevice(tab, focus = false) {
        tabs.forEach(item => {
            const selected = item === tab;
            item.setAttribute('aria-selected', String(selected));
            item.tabIndex = selected ? 0 : -1;
            projectWindow.querySelector('#' + item.getAttribute('aria-controls')).hidden = !selected;
        });
        if (focus) tab.focus({ preventScroll: true });
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => selectDevice(tab));
        tab.addEventListener('keydown', event => {
            let next;
            if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
            if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
            if (event.key === 'Home') next = 0;
            if (event.key === 'End') next = tabs.length - 1;
            if (next === undefined) return;
            event.preventDefault();
            selectDevice(tabs[next], true);
        });
    });
    function updateNavigation() {
        const top = scroller.getBoundingClientRect().top;
        let active = 0;
        sections.forEach((section, index) => {
            if (section.getBoundingClientRect().top - top <= 100) active = index;
        });
        navLinks.forEach((link, index) => {
            if (index === active) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
        });
    }
    navLinks.forEach((link, index) => {
        link.addEventListener('click', event => {
            event.preventDefault();
            const offset = sections[index].getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 30;
            scroller.scrollTo({ top: Math.max(0, offset), behavior: motion.matches ? 'instant' : 'smooth' });
        });
    });
    scroller.addEventListener('scroll', updateNavigation, { passive: true });
})();
