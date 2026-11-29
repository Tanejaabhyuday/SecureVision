import QRCode from "qrcode";
import React, { useEffect, useState } from "react";
import { Radio } from "lucide-react";

export default function DeviceLink({ url }) {
  const [open, setOpen] = useState(true);
  const [image, setImage] = useState("");
  useEffect(() => {
    let active = true;
    if (open)
      QRCode.toDataURL(url, { width: 192, margin: 4 })
        .then((value) => {
          if (active) setImage(value);
        })
        .catch(() => {
          if (active) setImage("");
        });
    return () => {
      active = false;
    };
  }, [open, url]);
  return (
    <div className="share-link">
      <Radio size={17} />
      <strong>Sign in on another device</strong>
      <a href={url} target="_blank" rel="noreferrer">
        {url}
      </a>
      <button aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Hide QR code" : "Show QR code"}
      </button>
      {open && (
        <div className="phone-qr">
          {image ? (
            <img
              src={image}
              width="192"
              height="192"
              alt="Scan to open TrustPass sign-in on your phone"
            />
          ) : (
            <span role="status">Use the sign-in link above while the QR code is unavailable.</span>
          )}
        </div>
      )}
    </div>
  );
}
