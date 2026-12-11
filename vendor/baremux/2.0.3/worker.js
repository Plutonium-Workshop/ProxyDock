(function () {
  'use strict';

  // The user likely has overwritten all networking functions after importing bare-client
  // It is our responsibility to make sure components of Bare-Client are using native networking functions
  const Response = globalThis.Response;

  let browserSupportsTransferringStreamsCache = null;
  function browserSupportsTransferringStreams() {
      if (browserSupportsTransferringStreamsCache === null) {
          const chan = new MessageChannel();
          const stream = new ReadableStream();
          let res;
          try {
              chan.port1.postMessage(stream, [stream]);
              res = true;
          }
          catch (err) {
              res = false;
          }
          browserSupportsTransferringStreamsCache = res;
          return res;
      }
      else {
          return browserSupportsTransferringStreamsCache;
      }
  }

  let currentTransport = null;
  let currentTransportName = "";
  const channel = new BroadcastChannel("bare-mux");
  channel.postMessage({ type: "refreshPort" });
  function noClients() {
      // @ts-expect-error mdn error constructor: new Error(message, options)
      return new Error("there are no bare clients", {
          cause: "No BareTransport was set. Try creating a BareMuxConnection and calling setTransport() or setManualTransport() on it before using BareClient."
      });
  }
  function handleConnection(port) {
      port.onmessage = async (event) => {
          const port = event.data.port;
          const message = event.data.message;
          if (message.type === "ping") {
              port.postMessage({ type: "pong" });
          }
          else if (message.type === "set") {
              try {
                  const AsyncFunction = (async function () { }).constructor;
                  // @ts-expect-error
                  const func = new AsyncFunction(message.client.function);
                  const [newTransport, name] = await func();
                  currentTransport = new newTransport(...message.client.args);
                  currentTransportName = name;
                  console.log("set transport to ", currentTransport, name);
                  port.postMessage({ type: "set" });
              }
              catch (err) {
                  console.error("error while processing 'set': ", err);
                  port.postMessage({ type: "error", error: err });
              }
          }
          else if (message.type === "get") {
              port.postMessage({ type: "get", name: currentTransportName });
          }
          else if (message.type === "fetch") {
              try {
                  if (!currentTransport)
                      throw noClients();
                  if (!currentTransport.ready)
                      await currentTransport.init();
                  const resp = await currentTransport.request(new URL(message.fetch.remote), message.fetch.method, message.fetch.body, message.fetch.headers, null);
                  if (!browserSupportsTransferringStreams() && resp.body instanceof ReadableStream) {
                      const conversionResp = new Response(resp.body);
                      resp.body = await conversionResp.arrayBuffer();
                  }
                  if (resp.body instanceof ReadableStream || resp.body instanceof ArrayBuffer) {
                      port.postMessage({ type: "fetch", fetch: resp }, [resp.body]);
                  }
                  else {
                      port.postMessage({ type: "fetch", fetch: resp });
                  }
              }
              catch (err) {
                  console.error("error while processing 'fetch': ", err);
                  port.postMessage({ type: "error", error: err });
              }
          }
          else if (message.type === "websocket") {
              try {
                  if (!currentTransport)
                      throw noClients();
                  if (!currentTransport.ready)
                      await currentTransport.init();
                  const onopen = (protocol) => {
                      message.websocket.channel.postMessage({ type: "open", args: [protocol] });
                  };
                  const onclose = (code, reason) => {
                      message.websocket.channel.postMessage({ type: "close", args: [code, reason] });
                  };
                  const onerror = (error) => {
                      message.websocket.channel.postMessage({ type: "error", args: [error] });
                  };
                  const onmessage = (data) => {
                      if (data instanceof ArrayBuffer) {
                          message.websocket.channel.postMessage({ type: "message", args: [data] }, [data]);
                      }
                      else {
                          message.websocket.channel.postMessage({ type: "message", args: [data] });
                      }
                  };
                  const [data, close] = currentTransport.connect(new URL(message.websocket.url), message.websocket.origin, message.websocket.protocols, message.websocket.requestHeaders, onopen, onmessage, onclose, onerror);
                  message.websocket.channel.onmessage = (event) => {
                      if (event.data.type === "data") {
                          data(event.data.data);
                      }
                      else if (event.data.type === "close") {
                          close(event.data.closeCode, event.data.closeReason);
                      }
                  };
                  port.postMessage({ type: "websocket" });
              }
              catch (err) {
                  console.error("error while processing 'websocket': ", err);
                  port.postMessage({ type: "error", error: err });
              }
          }
      };
  }
  // @ts-expect-error
  self.onconnect = (event) => {
      handleConnection(event.ports[0]);
  };

})();
//# sourceMappingURL=worker.js.map
