# YTPTube

## Documentation

- [YTPTube README](https://github.com/arabcoders/ytptube/blob/master/README.md) — what YTPTube does and how to use it.
- [Features](https://github.com/arabcoders/ytptube/blob/master/docs/features.md) — downloads, scheduled tasks, presets, conditions and media-server output.
- [Task Definitions](https://github.com/arabcoders/ytptube/blob/master/docs/task-definitions.md) — rules for following sites that have no feed.
- [Media Handlers](https://github.com/arabcoders/ytptube/blob/master/docs/media-handlers.md) — downloading protected media you are entitled to.

## What you get on StartOS

- **YTPTube's web app** at the **Web UI** interface, with its login switched on — upstream leaves it off.
- **Downloads kept on your server**, inside YTPTube or, if you choose, on a StartOS shared volume, or in File Browser or NextExplorer, where you can browse, share, and manage them.
- **Actions** on YTPTube's **Actions & Config** tab for its password, where downloads go, download and yt-dlp settings, and erasing everything it has downloaded.

## Signing in

YTPTube can't start until it has an admin password.

1. Run the **Reset Admin Password** action (a prompt on YTPTube's **Dashboard** tab links to it). It generates a password and shows it with the username, `admin`. Save them somewhere safe.
2. Start YTPTube and use them on its sign-in page.

Run **Reset Admin Password** again any time to roll a new password. It works immediately, and everyone who is signed in is signed out.

## Managing your account

Once you're signed in, YTPTube looks after the account itself: from its settings you can change your username and password, see which devices are signed in and sign them out one by one, and create API keys for other tools. An API key can do everything your account can, including running commands on your server through YTPTube's Toolbox and yt-dlp options, so keep keys as safe as your password.

If you change your password inside YTPTube, the one StartOS last showed you stops working. If you lose it, **Reset Admin Password** always gets you back in. The steps behind the sign-in page's **Forgot password?** link need shell access to the server; use the action instead.

## Getting set up

1. On YTPTube's **Dashboard** tab, click **Open UI** and sign in.
2. Paste a video or playlist URL to start downloading. Presets, schedules, and output options live in YTPTube's own settings.

## Choosing where downloads go

By default, downloads are saved inside YTPTube. You can have them land on a shared volume, or in File Browser or NextExplorer, instead.

### Shared volume

A shared volume is a folder on your server, on an attached drive or on a network share that you add under **System → Shared Volumes** in StartOS and can give several services access to.

1. Give YTPTube **Read/write** access to the volume, on YTPTube's **Shared Volumes** tab or in the volume's **Manage** dialog under **System → Shared Volumes**.
2. On YTPTube's **Actions & Config** tab, run **Select Download Destination**, choose **Shared Volume**, and pick the volume. **Folder** is where downloads go on it, `ytptube` unless you change it. Pick one that only YTPTube uses, because **Clear History** deletes everything in it.
3. YTPTube restarts, and from then on every download goes into that folder.

YTPTube can see every volume you give it access to, at `/mnt/volumes/<volume name>`, so its Toolbox tools can use them too. Renaming a volume needs nothing from you. If YTPTube loses access to the chosen volume, or the volume is offline, YTPTube doesn't start, and its **Download Location** health check says why. It starts again once the volume is back, or once you choose another destination.

### File Browser

1. Install **FileBrowser Quantum** from the Marketplace.
2. On YTPTube's **Actions & Config** tab, run **Select Download Destination** and choose **File Browser**.
3. YTPTube restarts, and from then on every download goes into a `ytptube-downloads` folder in File Browser.

If you already run the older File Browser, it works too, but it is no longer maintained. Switching it to FileBrowser Quantum keeps your files, and YTPTube keeps saving to the same folder.

### NextExplorer

1. Install **NextExplorer** from the Marketplace.
2. On YTPTube's **Actions & Config** tab, run **Select Download Destination** and choose **NextExplorer**. **NextExplorer Location** is the location YTPTube saves into, **YTPTube** unless you change it. Pick one that only YTPTube uses, because **Clear History** deletes everything in it.
3. YTPTube adds the location to NextExplorer if it isn't there yet and restarts. From then on every download goes into it.

NextExplorer's admin account sees the location straight away. To let another NextExplorer account see it, go to **Settings → Admin → Users** in NextExplorer, open that account's **Volumes** tab, and add the location.

**Renamed the location in NextExplorer?** Run **Select Download Destination** again and enter the new name. Otherwise, the next time YTPTube starts, it creates a new, empty location with the old name and saves there. If you remove the location in NextExplorer, restart YTPTube: downloads can't be saved until it has created the location again, empty.

**Moving from File Browser to NextExplorer?** NextExplorer's **Import Files from File Browser** action copies your existing downloads into its FileBrowser location. Then choose **NextExplorer** here, so new downloads go to YTPTube's location, before you uninstall File Browser.

### Either way

This is an either/or choice: while a shared volume or a file manager is selected, it is the _only_ place downloads go. Switch back any time by choosing **Local Storage**. Files already saved stay where they are, and downloads still waiting in the queue move with you.

If the file manager you chose is uninstalled, YTPTube saves downloads inside itself instead and shows a prompt on its **Dashboard** tab until you reinstall it or choose another destination.

## Keeping your home IP private

YTPTube connects to YouTube and every other site you download from, and those sites see your server's IP address. If you publish YTPTube through a tunnel to keep your home IP private, send its outbound traffic through that tunnel too. If you use the tunnel for another reason, such as a port your router can't forward, there is nothing to change.

## Adjusting how downloads run

Run **Download Settings** to change how many downloads run at once, how often a failed download is retried and how long to wait before each retry, and what happens to finished downloads:

- **Forget Finished Downloads After** clears old entries from the history list. The files themselves are kept.
- **Delete Files With Their History Entries** makes deleting a download in YTPTube delete its file too, including when you clear the whole list. It only finds files in the destination you are using now. If you switched destinations, delete older downloads from the file manager instead.

Each change restarts YTPTube.

## When YouTube downloads stop working

YouTube changes often, and YTPTube updates yt-dlp, the tool that does the downloading, every time it starts.

1. Restart YTPTube to pick up the newest yt-dlp.
2. If downloads still fail, run **yt-dlp Settings** and choose **Nightly**. Fixes usually arrive there first. Switch back to **Stable** once a new stable release is out.
3. To see what is going wrong, turn on **Verbose yt-dlp Logging** in the same action, try the download again, and read the service logs. The detail includes your server's public IP address, so check the logs before you share them, and turn it off when you are done.

## Erasing everything YTPTube has downloaded

**Clear History** deletes everything in YTPTube's own storage, in its folder in File Browser, in its location in NextExplorer and in its folder on the chosen shared volume, along with the download history and logs. Stop YTPTube first; the action is available only while it is stopped. Your account, presets and settings are kept. Scheduled downloads are switched off so they don't start downloading everything again; turn them back on in YTPTube when you want them.

## Backups

StartOS backups include your YTPTube settings, history, and account. **Downloaded media is not.** Downloads saved in File Browser or NextExplorer are covered by that service's own backup, and a shared volume is backed up on its own in StartOS; copy local downloads off the server yourself if you need to keep them. A restored shared volume has to be given to YTPTube and chosen in **Select Download Destination** again.
