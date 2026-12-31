// New Year greeting. Shows for 10 seconds on each visit, up to and including 3 January 2027.
(function () {
  if (window.greeted || Date.now() >= Date.parse('2027-01-04T00:00:00+05:30')) return;
  window.greeted = true;
  var at = document.querySelector('.greetat');
  var g = document.createElement('div');
  g.className = at ? 'greet' : 'greet greet-top';
  g.setAttribute('role', 'status');
  g.innerHTML = '<div class="rain" aria-hidden="true"></div><div class="gcard"><div class="splash" aria-hidden="true"></div>' +
    '<div class="spark" aria-hidden="true"></div><span class="gtop">Wishing you a</span>' +
    '<span class="gmain"><b>Happy</b> <b>New</b> <b>Year</b></span><span class="gyear">2027</span></div>';
  function add(name, styles, text) {
    var i = document.createElement('i');
    for (var k in styles) i.style.setProperty(k, styles[k]);
    i.textContent = text || '';
    g.querySelector(name).appendChild(i);
  }
  var colours = ['#ffd166', '#ff5c8a', '#ffffff', '#ff9f1c', '#f15bb5', '#fee440'];
  var rain = ['#ffd166', '#ff4d8d', '#4cc9f0', '#80ed99', '#c77dff'];
  var n, a, r;
  for (n = 0; n < 24; n++) add('.rain', { '--x': (n * 37 + 5) % 100 + '%', '--d': (n % 7) * 0.35 + 's', '--t': 2.8 + (n % 5) * 0.35 + 's', '--c': rain[n % 5] });
  for (n = 0; n < 20; n++) {
    a = n * Math.PI / 10;
    r = n % 2 ? 1 : 0.7;
    add('.splash', { '--x': Math.round(Math.cos(a) * 270 * r) + 'px', '--y': Math.round(Math.sin(a) * 170 * r) + 'px', '--d': (n % 4) * 0.12 + 's', '--c': colours[n % 6] }, ['\u273F', '\u2740', '\u2741', '\u273E'][n % 4]);
  }
  [[6, 14], [22, -6], [46, 8], [73, -8], [93, 18], [3, 58], [96, 62], [14, 96], [38, 106], [64, 94], [86, 104], [55, 40]].forEach(function (p, j) {
    add('.spark', { left: p[0] + '%', top: p[1] + '%', '--d': (j * 0.23) % 1.4 + 's' }, '\u2726');
  });
  (at || document.body).appendChild(g);
  setTimeout(function () { g.remove(); }, 10500);
})();
