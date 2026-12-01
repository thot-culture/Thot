/* Activités de l’article sur l’odorat. */
(() => {
  'use strict';

  function shuffle(items) {
    const order = [...items];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }

  function runGame(section, config) {
    const ui = section.querySelector('[data-jeu-interface]');
    const position = ui.querySelector('[data-jeu-position]');
    const question = ui.querySelector('[data-jeu-question]');
    const choices = ui.querySelector('[data-jeu-choix]');
    const result = ui.querySelector('[data-jeu-resultat]');
    const next = ui.querySelector('[data-jeu-suite]');
    const replay = ui.querySelector('[data-jeu-rejouer]');
    const progress = ui.querySelector('progress');
    const introduction = question.textContent;
    let rounds, index, score, answered;

    function showRound() {
      const round = rounds[index];
      answered = false;
      position.textContent = config.unit + ' ' + (index + 1) + ' sur ' + rounds.length;
      question.textContent = round.question || introduction;
      question.hidden = false;
      choices.replaceChildren(...shuffle(config.choices).map(value => {
        const button = document.createElement('button');
        button.type = 'button';
        button.value = value;
        button.textContent = value;
        return button;
      }));
      result.textContent = '';
      next.disabled = true;
      if (progress) progress.value = index;
      config.render?.(round);
    }

    function start() {
      rounds = shuffle(config.rounds);
      index = 0;
      score = 0;
      next.hidden = false;
      next.textContent = config.nextLabel;
      replay.hidden = !config.replayAnytime;
      config.start?.();
      showRound();
    }

    choices.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || answered) return;
      answered = true;
      const round = rounds[index];
      const correct = button.value === round.answer;
      score += Number(correct);
      for (const option of choices.children) {
        option.setAttribute('aria-disabled', 'true');
        if (option.value === round.answer) option.dataset.correct = '';
      }
      button.dataset.chosen = '';
      const feedback = correct ? 'Bonne réponse.' : 'Réponse incorrecte. Bonne réponse : ' + round.answer + '.';
      result.textContent = feedback + ' ' + config.explain(round);
      if (progress) progress.value = index + 1;
      next.disabled = false;
      if (index + 1 === rounds.length) next.textContent = 'Voir mon score';
    });

    next.addEventListener('click', () => {
      if (!answered) return;
      index++;
      if (index < rounds.length) {
        showRound();
        question.focus();
        return;
      }
      answered = false;
      position.textContent = 'Partie terminée';
      question.hidden = true;
      choices.replaceChildren();
      next.hidden = true;
      replay.hidden = false;
      replay.focus();
      result.textContent = 'Score final : ' + score + ' sur ' + rounds.length + '.';
    });

    replay.addEventListener('click', () => {
      start();
      question.focus();
    });
    start();
    ui.hidden = false;
  }

  function initProfiles(section) {
    const profiles = {
      A: [.95, .15, .65, .25, .08, .45],
      B: [.10, .75, .26, .95, .60, .12],
      C: [.80, .60, .12, .15, .95, .30],
    };
    const choices = Object.keys(profiles);
    const concentration = section.querySelector('input[type="range"]');
    const output = section.querySelector('output');
    const charts = section.querySelector('[data-profils]');
    const labels = ['Profil A', 'Profil B', 'Profil C', 'Profil inconnu'];
    const bars = labels.map((label, index) => {
      const panel = document.createElement('div');
      panel.className = 'odorat-profil';
      panel.dataset.profil = choices[index] || 'inconnu';
      const title = document.createElement('p');
      title.textContent = label;
      const list = document.createElement('ul');
      list.setAttribute('aria-label', label + ' sur 100');
      list.setAttribute('role', 'list');
      panel.append(title, list);
      charts.append(panel);

      return profiles.A.map((_, receptor) => {
        const item = document.createElement('li');
        const bar = document.createElement('span');
        bar.className = 'odorat-barre';
        bar.setAttribute('aria-hidden', 'true');
        const value = document.createElement('span');
        value.className = 'odorat-valeur';
        const name = document.createElement('span');
        name.textContent = 'R' + (receptor + 1);
        item.append(name, bar, value);
        list.append(item);
        return { bar, value };
      });
    });

    let unknown;
    const values = name => profiles[name].map(s => 100 * s * (concentration.value / 100) ** (2 - s));
    const format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
    function update() {
      output.value = concentration.value + ' %';
      concentration.setAttribute('aria-valuetext', output.value);
      [...choices, unknown].forEach((name, profile) => {
        values(name).forEach((value, receptor) => {
          const entry = bars[profile][receptor];
          entry.bar.style.setProperty('--reponse', value + '%');
          entry.value.textContent = format.format(value);
        });
      });
    }
    concentration.addEventListener('input', update);

    function explain(round) {
      const reference = values(round.answer);
      const others = choices.filter(name => name !== round.answer);
      const discriminants = others.map(name => {
        const comparison = values(name);
        const best = reference.reduce((index, value, receptor) =>
          Math.abs(value - comparison[receptor]) > Math.abs(reference[index] - comparison[index]) ? receptor : index, 0);
        return 'R' + (best + 1) + ' répond à ' + format.format(reference[best]) +
          ' pour ' + round.answer + ' et à ' + format.format(comparison[best]) + ' pour ' + name;
      });
      return 'À ' + concentration.value + ' % de concentration, ' + discriminants.join('. ') + '.';
    }

    runGame(section, {
      unit: 'Manche', choices, rounds: [...choices, ...choices].map(answer => ({ answer })),
      nextLabel: 'Manche suivante', explain,
      start() { concentration.value = 60; },
      render(round) {
        unknown = round.answer;
        update();
      },
    });
  }

  function initSenses(section) {
    const fallback = section.querySelector('[data-sens-questions]');
    const rounds = [...fallback.querySelectorAll('details')].map(entry => ({
      question: entry.querySelector('summary').textContent,
      answer: entry.dataset.reponse,
      explanation: entry.querySelector('p span').textContent,
    }));
    runGame(section, {
      unit: 'Question', choices: ['Goût', 'Odorat', 'Système trigéminal'], rounds,
      nextLabel: 'Question suivante', explain: round => round.explanation, replayAnytime: true,
    });
    fallback.hidden = true;
  }

  function initMap(section) {
    const buttons = [...section.querySelectorAll('[data-point]')];
    const markers = [...section.querySelectorAll('[data-repere]')];
    const segments = [...section.querySelectorAll('[data-segment]')];
    const textVersion = section.querySelector('[data-carte-texte-integral]');
    const points = [...textVersion.querySelectorAll('li')].map(item => ({
      title: item.querySelector('strong').textContent,
      text: item.querySelector('p').textContent,
    }));
    const heading = section.querySelector('[data-carte-titre]');
    const description = section.querySelector('[data-carte-texte]');
    const controls = Object.fromEntries([...section.querySelectorAll('[data-carte-action]')]
      .map(button => [button.dataset.carteAction, button]));
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const network = [6, 7, 8, 9];
    const guidedPoints = [[1], [2], [3], [4], [5], network];
    const visiblePaths = [[0], [0], [0, 1], [2], [2], [3], [3, 4], [3, 5, 6], [3, 7], [1]];
    let mode = 'libre';
    let index = 0;
    let timer = null;

    function stop() {
      window.clearTimeout(timer);
      timer = null;
    }

    function show() {
      const selected = mode === 'guide' ? guidedPoints[index] : [index + 1];
      const [first] = selected;
      const paths = selected.flatMap(point => visiblePaths[point - 1]);
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(selected.includes(i + 1))));
      markers.forEach((marker, i) => marker.classList.toggle('is-selected', selected.includes(i + 1)));
      segments.forEach((segment, i) => segment.classList.toggle('is-selected', paths.includes(i)));
      heading.textContent = selected === network ? '6–9. Les réseaux cérébraux' : first + '. ' + points[first - 1].title;
      description.textContent = selected === network
        ? 'Le cortex piriforme, certaines régions de l’amygdale et le cortex entorhinal reçoivent des signaux du bulbe en parallèle. L’hippocampe et le cortex orbitofrontal font partie des réseaux associés. Explore chaque repère pour lire son rôle.'
        : points[first - 1].text;
      controls.libre.setAttribute('aria-pressed', String(mode === 'libre'));
      controls.pause.disabled = timer === null;
      controls.suivre.textContent = mode === 'guide' && index < guidedPoints.length - 1 && timer === null && !motion.matches
        ? 'Reprendre le trajet' : 'Suivre le trajet';
      controls.precedent.disabled = index === 0;
      controls.suivant.disabled = index >= (mode === 'guide' ? guidedPoints.length : points.length) - 1;
    }

    function schedule() {
      if (motion.matches || index >= guidedPoints.length - 1) return;
      timer = window.setTimeout(() => {
        timer = null;
        index++;
        schedule();
        show();
      }, 6500);
    }

    function free(point) {
      stop();
      mode = 'libre';
      index = point;
      show();
    }

    buttons.forEach((button, i) => {
      const select = () => free(i);
      button.addEventListener('click', select);
      markers[i].querySelector('circle').addEventListener('click', select);
    });
    controls.libre.addEventListener('click', () => free(mode === 'guide' ? guidedPoints[index][0] - 1 : index));
    controls.suivre.addEventListener('click', () => {
      if (timer !== null) return;
      if (mode === 'libre' || index === guidedPoints.length - 1 || motion.matches) index = 0;
      mode = 'guide';
      schedule();
      show();
    });
    controls.pause.addEventListener('click', () => {
      stop();
      show();
      controls.suivre.focus();
    });
    controls.reset.addEventListener('click', () => free(0));
    for (const [action, direction] of [['precedent', -1], ['suivant', 1]]) {
      controls[action].addEventListener('click', () => {
        stop();
        index += direction;
        show();
        if (controls[action].disabled) controls[direction < 0 ? 'suivant' : 'precedent'].focus();
      });
    }
    motion.addEventListener?.('change', () => {
      if (motion.matches) stop();
      show();
    });
    section.querySelector('.odorat-points').hidden = false;
    section.querySelector('[data-carte-interface]').hidden = false;
    textVersion.open = false;
    show();
  }

  document.querySelectorAll('[data-odorat-profils]').forEach(initProfiles);
  document.querySelectorAll('[data-odorat-sens]').forEach(initSenses);
  document.querySelectorAll('[data-odorat-carte]').forEach(initMap);
})();
