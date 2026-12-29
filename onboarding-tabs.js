(()=>{'use strict';
const buttons=[...document.querySelectorAll('[data-learning-tab]')];
function show(){const training=location.hash==='#training';document.getElementById('onboardingPanel').hidden=training;document.getElementById('trainingPanel').hidden=!training;for(const b of buttons)b.setAttribute('aria-selected',String(b.dataset.learningTab===(training?'training':'onboarding')));if(window.steadyHandsAdminSession){if(training)window.loadTeamTraining?.();else window.loadTeamOnboarding?.();}}
buttons.forEach(b=>b.addEventListener('click',()=>{location.hash=b.dataset.learningTab;show();}));window.addEventListener('hashchange',show);window.addEventListener('steadyhands:admin-ready',show);show();
})();
