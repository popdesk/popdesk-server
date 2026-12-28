# Security

## Report a problem

Please don't open a public issue for a security problem. Open the **Security** tab of this
repository instead, and press **Report a vulnerability**. Only the maintainers can see it.

Tell us what happens, how to repeat it, and what someone could do with it. Test only on your
own server and your own PCs.

Only the newest version of the code gets fixes.

## What the server can and can't see

It can see each PC's ID, the version of its app, when it's online, and when and for how long
it was in calls. The owner of the server sees that too.

It can't see screens, files, codes, passwords or names of people. Usernames arrive hashed,
and the setup messages between two PCs are encrypted by the app.

## Tips for owners

- Finish the setup right after you deploy. The first person to open the page can claim it.
- Use a long password, and [lock your server](docs/guide.md#lock-it-recommended).
- Delete the secret `ADMIN_KEY` when you don't need it anymore.
