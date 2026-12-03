//! `machine.mosh`: open a terminal running `mosh` to a machine or SSH target.
//!
//! Mosh keeps a session over UDP, so a laptop that sleeps or changes network
//! keeps it. It is not a core machine: the terminal is an ordinary local one
//! (the core runs `mosh`, nothing on the other side needs herdr-core).

/// The `mosh` argv for a target as `ssh` takes it: `vps`, `user@host`,
/// `user@host:2222` or an `ssh://` / `mosh://` URL. `--ssh="ssh -p N"` is
/// added for a port, and `--` separates the target so neither it nor a remote
/// command is read as an option.
pub fn argv(target: &str) -> Result<Vec<String>, String> {
    let target = target.trim();
    if target.is_empty() {
        return Err("machine.mosh needs a target (user@host[:port])".into());
    }
    if target.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(format!("bad mosh target {target:?}: expected one host target"));
    }
    let body = match target.strip_prefix("ssh://").or_else(|| target.strip_prefix("mosh://")) {
        Some(rest) => rest.strip_suffix('/').unwrap_or(rest),
        None if target.contains("://") => return Err(format!("bad mosh target {target:?}: only ssh:// or mosh:// URLs are supported")),
        None => target,
    };
    if body.is_empty() || body.contains('/') {
        return Err(format!("bad mosh target {target:?}"));
    }
    let (user, host_part) = match body.rsplit_once('@') {
        Some((user, host)) => {
            if user.is_empty() || user.starts_with('-') {
                return Err(format!("bad mosh target {target:?}"));
            }
            (Some(user), host)
        }
        None => (None, body),
    };
    let (host, port) = split_port(host_part, target)?;
    if host.is_empty() || host.starts_with('-') {
        return Err(format!("bad mosh target {target:?}"));
    }
    let destination = match user {
        Some(user) => format!("{user}@{host}"),
        None => host.to_owned(),
    };
    let mut argv = vec!["mosh".to_owned()];
    if let Some(port) = port {
        argv.push(format!("--ssh=ssh -p {port}"));
    }
    argv.push("--".into());
    argv.push(destination);
    Ok(argv)
}

/// `host`, `host:port`, `[v6]` or `[v6]:port`; `None` when there is no port.
fn split_port<'a>(host_part: &'a str, target: &str) -> Result<(&'a str, Option<u16>), String> {
    if let Some(rest) = host_part.strip_prefix('[') {
        let Some((host, after)) = rest.split_once(']') else {
            return Err(format!("bad mosh target {target:?}: unclosed IPv6 bracket"));
        };
        if host.is_empty() {
            return Err(format!("bad mosh target {target:?}: empty host"));
        }
        return match after.strip_prefix(':') {
            None if after.is_empty() => Ok((host, None)),
            Some(port) => Ok((host, Some(port_number(port, target)?))),
            None => Err(format!("bad mosh target {target:?}")),
        };
    }
    match host_part.rsplit_once(':') {
        // A bare IPv6 address (several colons) has no port.
        Some(_) if host_part.matches(':').count() > 1 => Ok((host_part, None)),
        Some((host, port)) => Ok((host, Some(port_number(port, target)?))),
        None => Ok((host_part, None)),
    }
}

fn port_number(port: &str, target: &str) -> Result<u16, String> {
    let port: u16 = port.parse().map_err(|_| format!("bad port in mosh target {target:?}"))?;
    if port == 0 {
        return Err(format!("bad port in mosh target {target:?}"));
    }
    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::argv;

    #[test]
    fn a_target_becomes_a_mosh_command_with_the_port_on_ssh() {
        assert_eq!(argv("vps").unwrap(), ["mosh", "--", "vps"]);
        assert_eq!(argv("me@box").unwrap(), ["mosh", "--", "me@box"]);
        assert_eq!(argv("me@box:2222").unwrap(), ["mosh", "--ssh=ssh -p 2222", "--", "me@box"]);
        assert_eq!(argv("ssh://me@box:2222/").unwrap(), ["mosh", "--ssh=ssh -p 2222", "--", "me@box"]);
        assert_eq!(argv("mosh://box").unwrap(), ["mosh", "--", "box"]);
        assert_eq!(argv("[::1]:2222").unwrap(), ["mosh", "--ssh=ssh -p 2222", "--", "::1"]);
        assert_eq!(argv("::1").unwrap(), ["mosh", "--", "::1"]);
    }

    #[test]
    fn a_bad_target_is_refused_and_never_reaches_the_command_line() {
        for bad in ["", "  ", "two words", "-oProxyCommand=x", "user@", "@box", "host:0", "host:port", "ftp://box", "a/b"] {
            assert!(argv(bad).is_err(), "{bad:?}");
        }
    }
}
