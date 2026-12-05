"""Package the Kassa web build with the native Pikabu SDK adapter."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlparse
import zipfile


ROOT = Path(__file__).resolve().parents[1]
BOOTSTRAP = '<script type="text/javascript" src="html/html.nocache.js"></script>'
PIKABU_BOOTSTRAP = """<script>
    window.kassaPikabu.start().then(function () {
        var script = document.createElement('script');
        script.src = 'html/html.nocache.js';
        document.body.appendChild(script);
    });
</script>"""


def package(dist, output, sandbox, verify_url, include_sandbox_entry=False):
    required = ('index.html', 'html/html.nocache.js', 'assets/assets.txt')
    if any(not (dist / name).is_file() for name in required) or not any(dist.glob('html/*.cache.js')):
        raise ValueError('Run gradlew.bat :html:dist before packaging')

    url = urlparse(verify_url or '')
    if (verify_url or not sandbox) and (url.scheme != 'https' or not url.hostname or url.username or url.password):
        raise ValueError('Use an HTTPS receipt verification endpoint for a release build')
    if include_sandbox_entry and sandbox:
        raise ValueError('A sandbox entry can only be added to a release build')

    index = (dist / 'index.html').read_text(encoding='utf-8')
    if index.count(BOOTSTRAP) != 1 or index.count('<head>') != 1:
        raise ValueError('Unexpected web entry point')
    index = index.replace(BOOTSTRAP, PIKABU_BOOTSTRAP)
    for platform_script in ('vk-billing.js', 'ok-billing.js'):
        index = index.replace(f'<script src="{platform_script}"></script>', '')
    start = index.index('    <!-- Yandex Games SDK -->')
    end = index.index('    <script>\n        document.addEventListener("DOMContentLoaded",', start)
    index = index[:start] + index[end:]
    index = index.replace('<head>', '<head>\n'
                          '    <script src="pikabu-config.js"></script>\n'
                          '    <script src="pikabu.js"></script>', 1)

    output.parent.mkdir(parents=True, exist_ok=True)
    excluded = {'index.html', 'pikabu-config.js', 'pikabu-test.html', 'pikabu-test-config.js', 'pikabu.js', 'gamepush.js',
                'gamepush-config.js', 'vk-billing.js', 'ok-billing.js', 'refresh.png'}
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('index.html', index)
        config = {'sandbox': sandbox, 'verifyUrl': verify_url}
        archive.writestr('pikabu-config.js', 'window.KASSA_PIKABU_CONFIG = ' + json.dumps(config) + ';\n')
        if include_sandbox_entry:
            archive.writestr('pikabu-test.html', index.replace('src="pikabu-config.js"', 'src="pikabu-test-config.js"'))
            test_config = {'sandbox': True, 'verifyUrl': verify_url}
            archive.writestr('pikabu-test-config.js', 'window.KASSA_PIKABU_CONFIG = ' + json.dumps(test_config) + ';\n')
        archive.write(ROOT / 'html/webapp/pikabu.js', 'pikabu.js')
        for path in sorted(dist.rglob('*')):
            relative = path.relative_to(dist)
            if (path.is_file() and relative.parts[0] not in ('WEB-INF', 'META-INF')
                    and relative.as_posix() not in excluded and path.suffix not in ('.map', '.symbolMap')):
                archive.write(path, relative.as_posix())
    print(output.resolve())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'html/build/dist')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--sandbox', action='store_true')
    parser.add_argument('--verify-url')
    parser.add_argument('--include-sandbox-entry', action='store_true')
    args = parser.parse_args()
    filename = 'Kassa-Pikabu-Sandbox.zip' if args.sandbox else 'Kassa-Pikabu.zip'
    try:
        package(args.dist, args.output or ROOT / 'build/releases' / filename, args.sandbox, args.verify_url,
                args.include_sandbox_entry)
    except ValueError as error:
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    main()
