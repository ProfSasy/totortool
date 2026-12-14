// Controlla la sintassi dello script assemblato in index.html e di sw.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
new vm.Script(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), { filename: 'index.html' });
new vm.Script(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), { filename: 'sw.js' });
JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'));
console.log('Sintassi OK');
