// Feed the printed image through the browser video decoder, without a physical webcam.
export function useLabelCamera(dataUrl: string) {
  let track: MediaStreamTrack;
  cy.window().then(async win => {
    const canvas = win.document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d')!;
    const image = win.document.createElement('img');
    image.src = dataUrl;
    await image.decode();
    // A fixed downsample can blur the same QR modules on every frame.
    // Move the original label closer as a person would, keeping it centered.
    const sizes = [300, 280, 240, 200, 240, 280];
    Cypress.sinon.stub(win.navigator.mediaDevices, 'getUserMedia').callsFake(async () => {
      // Start the stream on request. Let the decoder attach to a blank
      // viewfinder before presenting the label, as with a physical camera.
      const stream = canvas.captureStream(10);
      track = stream.getVideoTracks()[0];
      const current = track;
      let frameIndex = 0;
      context.fillStyle = 'white';
      context.fillRect(0, 0, 640, 480);
      const timer = win.setInterval(() => {
        if (current.readyState === 'ended') return win.clearInterval(timer);
        context.fillRect(0, 0, 640, 480);
        if (++frameIndex <= 2) return;
        const size = sizes[Math.floor((frameIndex - 3) / 5) % sizes.length];
        context.drawImage(image, (640 - size) / 2, (480 - size) / 2, size, size);
      }, 100);
      return stream;
    });
  });
  return () => cy.then(() => expect(track.readyState).to.eq('ended'));
}
