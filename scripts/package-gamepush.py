"""Package a compiled Kassa web build for GamePush hosting."""
import argparse
import json
import os
from pathlib import Path
import re
import zipfile


ROOT = Path(__file__).resolve().parents[1]
BOOTSTRAP = '<script type="text/javascript" src="html/html.nocache.js"></script>'
GAMEPUSH_BOOTSTRAP = """<script>
    window.kassaGamePush.start().then(function () {
        var script = document.createElement('script');
        script.src = 'html/html.nocache.js';
        document.body.appendChild(script);
    });
</script>"""


def package(dist, output, project_id, public_token):
    if not re.fullmatch(r'[1-9][0-9]*', project_id or ''):
        raise ValueError('Set KASSA_GAMEPUSH_PROJECT_ID to the numeric project ID for Kassa')
    if not re.fullmatch(r'[A-Za-z0-9_-]+', public_token or ''):
        raise ValueError('Set KASSA_GAMEPUSH_PUBLIC_TOKEN to the public SDK token for Kassa')

    required = ('index.html', 'gamepush.js', 'html/html.nocache.js', 'assets/assets.txt')
    if any(not (dist / name).is_file() for name in required) or not any(dist.glob('html/*.cache.js')):
        raise ValueError('Run gradlew.bat :html:dist to prepare the current web build')
    index = (dist / 'index.html').read_text(encoding='utf-8')
    if index.count(BOOTSTRAP) != 1 or index.count('<head>') != 1:
        raise ValueError('Unexpected web entry point')
    index = index.replace(BOOTSTRAP, GAMEPUSH_BOOTSTRAP)
    index = index.replace('<script src="vk-billing.js"></script>', '')
    index = index.replace('<script src="ok-billing.js"></script>', '')
    scripts = ('<script src="gamepush-config.js"></script>\n'
               '    <script src="gamepush.js"></script>\n')
    # Configuration must precede the head scripts that choose the SDK.
    index = index.replace('<head>', '<head>\n    ' + scripts, 1)
    settings = {'projectId': int(project_id), 'publicToken': public_token}
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('index.html', index)
        archive.writestr('gamepush-config.js', 'window.KASSA_GAMEPUSH_CONFIG = ' + json.dumps(settings) + ';\n')
        for path in sorted(dist.rglob('*')):
            relative = path.relative_to(dist)
            if relative.parts[0] in ('WEB-INF', 'META-INF') or relative.as_posix() in (
                'index.html', 'gamepush-config.js', 'vk-billing.js', 'ok-billing.js', 'pikabu.js', 'refresh.png'
            ) or path.suffix in ('.symbolMap', '.map'):
                continue
            if path.is_file():
                archive.write(path, relative.as_posix())
    print(output.resolve())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'html/build/dist')
    parser.add_argument('--output', type=Path, default=ROOT / 'build/releases/Kassa-GamePush.zip')
    args = parser.parse_args()
    try:
        package(args.dist, args.output, os.getenv('KASSA_GAMEPUSH_PROJECT_ID'),
                os.getenv('KASSA_GAMEPUSH_PUBLIC_TOKEN'))
    except ValueError as error:
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    main()
