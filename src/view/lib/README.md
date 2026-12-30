# 第三方的画面库

## 画面：Preact 和 htm

新面板用 Preact 加 htm 画画面。Orca 的网页面板只能导入插件自己文件夹里的文件，所以把库拷进来，一个文件，不用打包。

| | |
| --- | --- |
| 文件 | `preact-htm.mjs` |
| 来源 | npm 包 `htm` 的 `preact/standalone.module.js`，原样拷贝，没有改动 |
| 版本 | htm 3.1.1。里面带着打包 htm 时用的 Preact 10（具体是 10 的哪一个小版本，文件里没有写） |
| 校验值（SHA-256） | `72284e8e9079c87817145df1110f74e8a2aa040b2fc384922e18dfcb46fc1fd7` |
| 大小 | 13194 字节 |
| 许可 | htm：Apache-2.0，全文在 `LICENSE-htm.txt`。Preact：MIT，全文在 `LICENSE-preact.txt` |

`preact-htm.d.mts` 是我们自己写的类型说明，只写了用到的那几样。

### 怎么换版本

```bash
npm pack htm@<版本>            # 在一个临时文件夹里
tar -xzf htm-<版本>.tgz
cp package/preact/standalone.module.js src/view/lib/preact-htm.mjs
sha256sum src/view/lib/preact-htm.mjs   # 把上面的校验值和版本一起改掉
```

换了以后跑一遍 `orca plugin test .`，再在真的 Orca 里打开面板看一眼。

## 二维码：uqr

登录飞书、建机器人时的二维码，就在这台电脑上画，链接不发给任何画图的网址。

| | |
| --- | --- |
| 文件 | `uqr.mjs` |
| 来源 | npm 包 [`uqr`](https://github.com/unjs/uqr) 的 `dist/index.mjs`，原样拷贝，没有改动；没有别的依赖，不联网 |
| 版本 | 0.1.3。npm 给的校验值 `sha512-0rjE8iEJe4YmT9TOhwsZtqCMRLc5DXZUI2UEYUUg63ikBkqqE5EYWaI0etFe/5KUcmcYwLih2RND1kq+hrUJXA==`，下载时核对过 |
| 校验值（SHA-256） | `7f0e61c2f13bb3724edee7bfb876e13c54ac9ee4fcfa283c9fa93cfb1241c325` |
| 大小 | 27482 字节 |
| 许可 | MIT（Project Nayuki 的二维码算法，Anthony Fu 整理成这个包），全文在 `LICENSE-uqr.txt` |

`uqr.d.mts` 是我们自己写的类型说明，只写了用到的那一个函数。换版本的做法和上面一样，拷的是 `package/dist/index.mjs`。
