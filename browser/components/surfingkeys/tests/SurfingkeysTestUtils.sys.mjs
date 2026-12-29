/* Any copyright is dedicated to the Public Domain.
 * https://creativecommons.org/publicdomain/zero/1.0/ */

const CONFIG_FILE_PREF = "browser.surfingkeys.configFile";

export const SurfingkeysTestUtils = {
  /**
   * For tests of Firefox in which a script moves the focus to a field.
   * Surfingkeys takes it away again until the user has done something.
   *
   * @param {Function} registerCleanupFunction
   */
  async letPagesFocusFields(registerCleanupFunction) {
    let path = await IOUtils.createUniqueFile(
      PathUtils.tempDir,
      "surfingkeys.js"
    );
    await IOUtils.writeUTF8(path, "settings.stealFocusOnLoad = false;");
    Services.prefs.setStringPref(CONFIG_FILE_PREF, path);
    registerCleanupFunction(async () => {
      Services.prefs.clearUserPref(CONFIG_FILE_PREF);
      await IOUtils.remove(path);
    });
  },
};
