// Codexus Scan for HarmonyOS: hosts the shared Codexus Scan engine inside ArkWeb.
import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';

class CodexusBridge {
  private context: common.UIAbilityContext;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  // Called from the web app with a base64 file. Lets the user choose where to save it.
  saveFile(name: string, base64: string): string {
    const helper = new util.Base64Helper();
    const bytes: Uint8Array = helper.decodeSync(base64);
    const options = new picker.DocumentSaveOptions();
    options.newFileNames = [name];
    const savePicker = new picker.DocumentViewPicker(this.context);
    savePicker.save(options).then((uris: string[]) => {
      if (uris.length === 0) return;
      const file = fs.openSync(uris[0], fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
      fs.writeSync(file.fd, bytes.buffer);
      fs.closeSync(file);
    });
    return name;
  }
}

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: CodexusBridge = new CodexusBridge(AppStorage.get('abilityContext') as common.UIAbilityContext);

  onBackPress(): boolean {
    if (this.controller.accessBackward()) {
      this.controller.backward();
      return true;
    }
    return false;
  }

  build() {
    Column() {
      Web({ src: $rawfile('www/index.html'), controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .databaseAccess(true)
        .mediaPlayGestureAccess(false)
        .javaScriptProxy({
          object: this.bridge,
          name: 'codexusHarmony',
          methodList: ['saveFile'],
          controller: this.controller
        })
        .onPermissionRequest((event) => {
          // Grant the camera to the scanner page.
          if (event) {
            event.request.grant(event.request.getAccessibleResource());
          }
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#FFFFFF')
  }
}
